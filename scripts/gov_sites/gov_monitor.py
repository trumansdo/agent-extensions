#!/usr/bin/env python3
"""政府网站政策监控抓取器 — 单文件整合版

覆盖 36 个中国政府权威网站，自动翻日历/翻页抓取文章。
支持断点续抓（JSONL 增量输出）。

用法:
    python gov_monitor.py                    # 抓取最近 1 个月
    python gov_monitor.py --months 3         # 抓取最近 3 个月
    python gov_monitor.py --start 2024-01    # 从指定月份开始
    python gov_monitor.py --list             # 列出所有已注册站点

依赖:
    pip install playwright
    playwright install chromium

代理:
    自动使用 HTTP_PROXY/HTTPS_PROXY = http://10.89.122.10:13873
"""
from __future__ import annotations

import json
import logging
import os
import re
import sys
import time
import urllib.request
import urllib.error
from abc import ABC, abstractmethod
from dataclasses import dataclass, field, asdict
from datetime import datetime
from pathlib import Path
from typing import Optional, Callable, Any

# ================================================================
# 常量
# ================================================================

PROXY = "http://10.89.122.10:13873"
CHROME = r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0",
    "Accept": "text/html,application/xhtml+xml",
}
_ENCODING_CANDIDATES = ("utf-8", "gbk", "gb2312", "gb18030")

logger = logging.getLogger("gov_monitor")

# ================================================================
# 1. 数据模型
# ================================================================


@dataclass
class ArticleRecord:
    """所有 extractor 输出的统一文章记录。"""

    source_url: str
    source_name: str
    title: str
    url: str
    publish_time: Optional[datetime] = None
    department: str = ""
    domain: str = ""
    category: str = ""
    content_text: str = ""
    raw_html: str = ""
    crawl_time: datetime = field(default_factory=datetime.now)

    def to_dict(self) -> dict:
        d = asdict(self)
        d["publish_time"] = self.publish_time.isoformat() if self.publish_time else None
        d["crawl_time"] = self.crawl_time.isoformat()
        return d


# ================================================================
# 2. 抽象基类
# ================================================================


@dataclass
class FetchConfig:
    """抓取行为配置。"""
    encoding: str = "utf-8"
    timeout: int = 15
    rate_limit: float = 0.5
    use_playwright: bool = False


class BaseExtractor(ABC):
    """所有网站 extractor 的基类。

    子类必须定义: domain, source_name, base_url, list_pattern
    子类必须实现: parse_list(), parse_detail()
    可选覆盖: config: FetchConfig
    """

    # 全局共享的浏览器实例（多级降级复用）
    _global_playwright: Any = None
    _global_browser: Any = None
    _global_nodriver: Any = None
    _browser_refcount: int = 0

    domain: str = ""
    source_name: str = ""
    base_url: str = ""
    list_pattern: str = ""
    config: FetchConfig = FetchConfig()

    def __init__(self) -> None:
        self._last_request_time = 0.0
        self._on_article: Callable[[ArticleRecord], None] | None = None
        self._setup_proxy()

    # ---- 子类必须实现 ----

    @abstractmethod
    def parse_list(self, html: str, list_url: str) -> list[dict]:
        """从列表页 HTML 提取 [{title, url, date?}, ...]"""
        ...

    @abstractmethod
    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        """从详情页 HTML 提取 ArticleRecord"""
        ...

    # ---- 翻日历（默认实现） ----

    def crawl_month(self, year: int, month: int) -> list[ArticleRecord]:
        list_url = self._build_list_url(year, month)
        logger.info(f"[{self.source_name}] {year}-{month:02d}: {list_url}")
        html = self._fetch_smart(list_url, use_playwright=self.config.use_playwright, is_spa=getattr(self, 'is_spa', False))
        if not html:
            return []
        return self._fetch_details(self.parse_list(html, list_url))

    def crawl_range(self, start_year: int, start_month: int,
                    end_year: int, end_month: int) -> list[ArticleRecord]:
        """时间范围抓取。翻页模式下直接抓全部页面（文章按时间倒序排列）。"""
        return self._crawl_all_pages()

    # ---- HTTP 层 ----

    def _fetch_smart(self, url: str, *, use_playwright: bool = False, is_spa: bool = False) -> Optional[str]:
        self._rate_limit()
        if not use_playwright:
            return self._fetch(url)
        return self._fetch_fallback(url) if is_spa else self._fetch_playwright(url)

    def _fetch(self, url: str) -> Optional[str]:
        req = urllib.request.Request(url, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=self.config.timeout) as resp:
                return self._decode(resp.read(), resp.headers.get_content_charset())
        except urllib.error.HTTPError as e:
            logger.warning(f"HTTP {e.code} for {url}")
            return None
        except Exception as e:
            logger.warning(f"Fetch failed for {url}: {e}")
            return None

    def _fetch_fallback(self, url: str) -> Optional[str]:
        """多级降级：nodriver → Playwright → DrissionPage"""
        for name, fetcher in [
            ("nodriver", self._fetch_nodriver),
            ("playwright", self._fetch_playwright),
            ("drission", self._fetch_drission),
        ]:
            try:
                html = fetcher(url)
                if html:
                    return html
                logger.warning(f"[{self.source_name}] {name}: empty content")
            except Exception as e:
                logger.warning(f"[{self.source_name}] {name}: {e}")
        return None

    def _fetch_nodriver(self, url: str) -> Optional[str]:
        import asyncio
        return asyncio.run(self._fetch_nodriver_async(url))

    async def _fetch_nodriver_async(self, url: str) -> Optional[str]:
        import nodriver as uc
        if BaseExtractor._global_nodriver is None:
            try:
                BaseExtractor._global_nodriver = await uc.start(
                    headless=True,
                    no_sandbox=True,
                    browser_executable_path=CHROME,
                    browser_args=[f"--proxy-server={PROXY}"],
                )
            except Exception:
                BaseExtractor._global_nodriver = None
                raise
        try:
            page = await BaseExtractor._global_nodriver.get(url, new_tab=True)
            await page.sleep(3)
            return await page.get_content()
        except Exception:
            raise

    def _fetch_playwright(self, url: str) -> Optional[str]:
        if BaseExtractor._global_browser is None:
            from playwright.sync_api import sync_playwright
            BaseExtractor._global_playwright = sync_playwright().start()
            BaseExtractor._global_browser = BaseExtractor._global_playwright.chromium.launch(
                headless=True,
                executable_path=CHROME,
                args=[f"--proxy-server={PROXY}"],
            )
        try:
            context = BaseExtractor._global_browser.new_context()
            page = context.new_page()
            page.goto(url, timeout=30_000)
            page.wait_for_timeout(3_000)
            html = page.content()
            context.close()
            return html
        except Exception as e:
            logger.warning(f"Playwright failed for {url}: {e}")
            return None

    def _fetch_drission(self, url: str) -> Optional[str]:
        from DrissionPage import ChromiumPage, ChromiumOptions
        co = ChromiumOptions()
        co.set_browser_path(CHROME)
        co.set_argument(f"--proxy-server={PROXY}")
        page = ChromiumPage(addr_or_opts=co)
        try:
            page.get(url, timeout=30)
            html = page.html
            page.quit(timeout=3)
            return html
        except Exception as e:
            try:
                page.quit(timeout=3)
            except Exception:
                pass
            logger.warning(f"DrissionPage failed for {url}: {e}")
            return None

    # ---- 编码检测 ----

    def _decode(self, raw: bytes, declared_charset: Optional[str] = None) -> str:
        if declared_charset:
            try:
                return raw.decode(declared_charset)
            except (UnicodeDecodeError, LookupError):
                pass
        m = re.search(rb'charset[="\s]+([\w-]+)', raw[:2048], re.IGNORECASE)
        if m:
            try:
                return raw.decode(m.group(1).decode("ascii").lower())
            except (UnicodeDecodeError, LookupError):
                pass
        for enc in _ENCODING_CANDIDATES:
            try:
                return raw.decode(enc)
            except UnicodeDecodeError:
                continue
        return raw.decode(self.config.encoding, errors="replace")

    # ---- 工具方法 ----

    def _fetch_details(self, articles_meta: list[dict]) -> list[ArticleRecord]:
        records = []
        for meta in articles_meta:
            detail_html = self._fetch(meta["url"])
            if not detail_html:
                continue
            record = self.parse_detail(detail_html, meta["url"])
            if record:
                records.append(record)
                if self._on_article:
                    self._on_article(record)
        logger.info(f"[{self.source_name}] {len(records)} 篇")
        return records

    def _build_list_url(self, year: int, month: int) -> str:
        return (self.base_url.rstrip("/") + self.list_pattern
                .replace("{YYYYMM}", f"{year}{month:02d}")
                .replace("{YYYY}", str(year))
                .replace("{MM}", f"{month:02d}"))

    def _rate_limit(self) -> None:
        elapsed = time.time() - self._last_request_time
        if elapsed < self.config.rate_limit:
            time.sleep(self.config.rate_limit - elapsed)
        self._last_request_time = time.time()

    @staticmethod
    def _setup_proxy() -> None:
        os.environ["HTTP_PROXY"] = PROXY
        os.environ["HTTPS_PROXY"] = PROXY

    @staticmethod
    def _extract_date_from_url(url: str) -> Optional[datetime]:
        m = re.search(r"t(\d{8})", url)
        return datetime.strptime(m.group(1), "%Y%m%d") if m else None

    @staticmethod
    def _clean_html(html: str) -> str:
        return re.sub(r"<[^>]+>", "", html).strip()

    @staticmethod
    def _extract_by_regex(html: str, pattern: str, group: int = 1) -> str:
        m = re.search(pattern, html)
        return m.group(group).strip() if m else ""

    def close(self) -> None:
        """释放全局浏览器资源。"""
        if BaseExtractor._global_browser:
            BaseExtractor._global_browser.close()
            BaseExtractor._global_browser = None
        if BaseExtractor._global_playwright:
            BaseExtractor._global_playwright.stop()
            BaseExtractor._global_playwright = None
        if BaseExtractor._global_nodriver:
            try:
                BaseExtractor._global_nodriver.stop()
            except Exception:
                pass
            BaseExtractor._global_nodriver = None


# ================================================================
# 3. 配置化 CMS Extractor（覆盖 24 个标准政府 CMS 站点）
# ================================================================


@dataclass
class CmsSiteConfig:
    """单个 CMS 站点的抓取配置。

    list_pages: 栏目列表页路径列表，如 ["/xwdt/", "/xxgk/"]
    pagination_pattern: 翻页模板，{page} 从 2 开始，如 "index_{page}.html"
    """
    domain: str = ""
    source_name: str = ""
    base_url: str = ""
    list_pages: list[str] = field(default_factory=list)
    pagination_pattern: str = "index_{page}.html"
    type: str = "cms"  # cms | spa
    max_pages: int = 10
    list_link_regex: str = ""
    list_date_regex: str = ""
    detail_title_regex: str = r"<title>([^<]+)</title>"
    detail_time_regex: str = r"(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})"
    detail_dept_regex: str = r"来源[：:]\s*([^<\n]+)"
    detail_content_regex: str = ""
    fetch_config: FetchConfig = field(default_factory=FetchConfig)
    encoding: str = "utf-8"
    parse_list_fn: Optional[Callable] = None
    parse_detail_fn: Optional[Callable] = None


class CmsExtractor(BaseExtractor):
    """配置驱动的 CMS extractor — 栏目翻页模式。"""

    def __init__(self, config: CmsSiteConfig) -> None:
        self._cfg = config
        self.domain = config.domain
        self.source_name = config.source_name
        self.base_url = config.base_url
        self.list_pattern = ""  # 不再使用
        self.config = config.fetch_config
        self.config.encoding = config.encoding
        super().__init__()

    # ---- 翻页抓取（替代翻日历） ----

    def crawl_month(self, year: int, month: int) -> list[ArticleRecord]:
        """忽略年月参数，改为按栏目翻页全量抓取。"""
        return self._crawl_all_pages()

    def _crawl_all_pages(self) -> list[ArticleRecord]:
        """遍历所有 list_pages，每页翻页直到无新文章。"""
        all_records = []
        for lp in self._cfg.list_pages:
            page_url = self.base_url.rstrip("/") + lp
            records = self._crawl_single_list(page_url)
            all_records.extend(records)
            logger.info(f"[{self.source_name}] {lp}: {len(records)} 篇")
        return all_records

    def _crawl_single_list(self, first_page_url: str) -> list[ArticleRecord]:
        """从第一页开始翻页抓取。"""
        records = []
        seen_on_page: set[str] = set()
        prev_html_hash: str = ""

        for page_num in range(1, self._cfg.max_pages + 1):
            if page_num == 1:
                url = first_page_url
            else:
                url = self._build_page_url(first_page_url, page_num)

            html = self._fetch_smart(url, use_playwright=self.config.use_playwright or self._cfg.type == "spa", is_spa=self._cfg.type == "spa")
            if not html:
                break

            # 内容哈希检测：相同内容 = 到底/循环
            import hashlib
            html_hash = hashlib.md5(html.encode()).hexdigest()
            if html_hash == prev_html_hash:
                break
            prev_html_hash = html_hash

            articles_meta = self.parse_list(html, url)
            if not articles_meta:
                break

            # 去重检测：如果本页所有链接都已见过，说明到底了
            new_meta = [m for m in articles_meta if m["url"] not in seen_on_page]
            if not new_meta:
                break
            for m in new_meta:
                seen_on_page.add(m["url"])

            page_records = self._fetch_details(new_meta)
            records.extend(page_records)

            if len(new_meta) < 5:  # 最后一页文章数很少
                break

        return records

    def _build_page_url(self, first_page_url: str, page_num: int) -> str:
        """根据第一页 URL 和页码构建翻页 URL。"""
        pattern = self._cfg.pagination_pattern.replace("{page}", str(page_num))
        # 如果第一页以 index.html 结尾，替换为 index_N.html
        if first_page_url.endswith("index.html"):
            return first_page_url.replace("index.html", pattern)
        if first_page_url.endswith("index.htm"):
            return first_page_url.replace("index.htm", pattern)
        # 否则拼接
        return first_page_url.rstrip("/") + "/" + pattern

    @staticmethod
    def _resolve_url(href: str, base_page_url: str) -> str:
        """基于列表页 URL 解析相对链接为绝对 URL。

        处理: ./xxx  ../xxx  /xxx  //host/xxx  https://xxx
        """
        from urllib.parse import urljoin
        # urljoin 能正确处理所有相对路径形式
        return urljoin(base_page_url, href)

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        if self._cfg.parse_list_fn:
            return self._cfg.parse_list_fn(html, list_url)
        articles = []
        pattern = self._cfg.list_link_regex
        if not pattern:
            return articles
        for m in re.finditer(pattern, html):
            url = m.group(1)
            title = m.group(2).strip() if m.lastindex >= 2 else ""
            # URL 规范化：基于列表页 URL 解析相对路径
            url = self._resolve_url(url, list_url)
            item = {"title": title, "url": url}
            if self._cfg.list_date_regex and m.lastindex >= 3:
                item["date"] = m.group(3).strip()
            articles.append(item)
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        if self._cfg.parse_detail_fn:
            return self._cfg.parse_detail_fn(html, url)
        title = self._extract_by_regex(html, self._cfg.detail_title_regex)
        if not title:
            return None
        publish_time = None
        if self._cfg.detail_time_regex:
            tm = re.search(self._cfg.detail_time_regex, html)
            if tm:
                try:
                    publish_time = datetime.strptime(tm.group(1), "%Y-%m-%d %H:%M")
                except ValueError:
                    try:
                        publish_time = datetime.strptime(tm.group(1), "%Y-%m-%d")
                    except ValueError:
                        pass
        department = ""
        if self._cfg.detail_dept_regex:
            department = self._extract_by_regex(html, self._cfg.detail_dept_regex)
        content_text = ""
        if self._cfg.detail_content_regex:
            cm = re.search(self._cfg.detail_content_regex, html, re.DOTALL)
            if cm:
                content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url=self.base_url.replace("https://", "").rstrip("/"),
            source_name=self.source_name, title=title.strip(), url=url,
            publish_time=publish_time, department=department,
            domain=self.domain, content_text=content_text, raw_html=html,
        )


# ================================================================
# 4. 各网站 Extractor
# ================================================================

# ---- 4.1 工业和信息化部（Playwright 列表页） ----

class MiitExtractor(BaseExtractor):
    domain = "经济发展"
    source_name = "工业和信息化部"
    base_url = "https://www.miit.gov.cn"
    list_pattern = "/xwfb/{category}/index.html"
    config = FetchConfig(use_playwright=True)

    CATEGORIES = {
        "szyw": "时政要闻", "gxdt": "工信动态", "bldhd": "部领导活动",
        "sjfzrfb": "司局负责人发布", "xwfbh": "新闻发布会",
        "gzdt": "工作动态", "zxzc": "最新政策",
    }

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="(/xwfb/[^"]+?art_\w+\.html)"[^>]*?title="([^"]*)"', html):
            articles.append({"title": m.group(2).strip(), "url": self.base_url + m.group(1)})
        if not articles:
            for m in re.finditer(r'href="(/xwfb/[^"]+?art_\w+\.html)"[^>]*?>([^<]+)</a>', html):
                articles.append({"title": m.group(2).strip(), "url": self.base_url + m.group(1)})
        return articles

    def crawl_month(self, year: int, month: int) -> list[ArticleRecord]:
        all_records = []
        for cat_key in self.CATEGORIES:
            records = self._crawl_category(cat_key, max_pages=3)
            all_records.extend(records)
        return all_records

    def _crawl_category(self, category: str, max_pages: int = 3) -> list[ArticleRecord]:
        records = []
        for page_num in range(1, max_pages + 1):
            url = f"{self.base_url}/xwfb/{category}/index.html" if page_num == 1 else \
                  f"{self.base_url}/xwfb/{category}/index_{page_num}.html"
            html = self._fetch_smart(url, use_playwright=True)
            if not html:
                break
            articles_meta = self.parse_list(html, url)
            if not articles_meta:
                break
            records.extend(self._fetch_details(articles_meta))
        return records

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        publish_time = None
        tm = re.search(r"(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})", html)
        if tm:
            try:
                publish_time = datetime.strptime(tm.group(1), "%Y-%m-%d %H:%M")
            except ValueError:
                pass
        department = self._extract_by_regex(html, r"来源[：:]\s*([^<\n]+)")
        content_text = ""
        cm = re.search(r'class="[^"]*ccontent[^"]*"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url="miit.gov.cn", source_name=self.source_name,
            title=title.strip(), url=url, publish_time=publish_time,
            department=department, domain=self.domain,
            content_text=content_text, raw_html=html,
        )


# ---- 4.2 中国政府网 ----

class GovExtractor(BaseExtractor):
    domain = "国家政策"
    source_name = "中国政府网"
    base_url = "https://www.gov.cn"
    list_pattern = "/yaowen/{YYYYMM}/"

    COLUMNS = {
        "yaowen": ("/yaowen/liebiao/", "要闻"),
        "lianbo": ("/lianbo/liebiao/", "联播"),
        "zhengce": ("/zhengce/liebiao/", "政策"),
    }

    def crawl_month(self, year: int, month: int) -> list[ArticleRecord]:
        all_records = []
        for _col_key, (path, _name) in self.COLUMNS.items():
            html = self._fetch(f"{self.base_url}{path}")
            if not html:
                continue
            all_records.extend(self._fetch_details(self.parse_list(html, f"{self.base_url}{path}")))
        return all_records

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="(/[^"]+?content_\d+\.htm)"[^>]*?title="([^"]*)"', html):
            articles.append({"title": m.group(2).strip(), "url": self.base_url + m.group(1)})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r'<meta\s+name="ArticleTitle"\s+content="([^"]*)"')
        if not title:
            title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        publish_time = None
        tm = re.search(r'<meta\s+name="PubDate"\s+content="([^"]*)"', html)
        if tm:
            try:
                publish_time = datetime.strptime(tm.group(1).strip(), "%Y-%m-%d %H:%M")
            except ValueError:
                pass
        department = self._extract_by_regex(html, r'<meta\s+name="ContentSource"\s+content="([^"]*)"')
        content_text = ""
        cm = re.search(r'class="pages_content"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url="gov.cn", source_name=self.source_name,
            title=title.strip(), url=url, publish_time=publish_time,
            department=department, domain=self.domain,
            content_text=content_text, raw_html=html,
        )


# ---- 4.3 中国军网 ----

class Military81Extractor(BaseExtractor):
    domain = "军事"
    source_name = "中国军网"
    base_url = "https://www.81.cn"
    list_pattern = "/xw/{YYYYMM}/"

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="(/[^"]+?\.html)"[^>]*?title="([^"]*)"', html):
            url = m.group(1)
            if not url.startswith("http"):
                url = self.base_url + url
            articles.append({"title": m.group(2).strip(), "url": url})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        publish_time = None
        tm = re.search(r"(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})", html)
        if tm:
            try:
                publish_time = datetime.strptime(tm.group(1), "%Y-%m-%d %H:%M")
            except ValueError:
                pass
        content_text = ""
        cm = re.search(r'class="article_con"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url="81.cn", source_name=self.source_name,
            title=title.strip(), url=url, publish_time=publish_time,
            domain=self.domain, content_text=content_text, raw_html=html,
        )


# ---- 4.4 中纪委 ----

class CcdiExtractor(BaseExtractor):
    domain = "会议发布"
    source_name = "中央纪委国家监委"
    base_url = "https://www.ccdi.gov.cn"
    list_pattern = "/toutiao/{YYYYMM}/"

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="(/[^"]+?t\d{8}_\d+\.html)"[^>]*?title="([^"]*)"', html):
            articles.append({"title": m.group(2).strip(), "url": self.base_url + m.group(1)})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        publish_time = None
        tm = re.search(r"(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})", html)
        if tm:
            try:
                publish_time = datetime.strptime(tm.group(1), "%Y-%m-%d %H:%M")
            except ValueError:
                pass
        content_text = ""
        cm = re.search(r'class="article_con"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url="ccdi.gov.cn", source_name=self.source_name,
            title=title.strip(), url=url, publish_time=publish_time,
            domain=self.domain, content_text=content_text, raw_html=html,
        )


# ---- 4.5 学信网 ----

class ChsiExtractor(BaseExtractor):
    domain = "教育"
    source_name = "学信网"
    base_url = "https://www.chsi.com.cn"
    list_pattern = "/xw/{YYYYMM}/"
    config = FetchConfig(rate_limit=2.0, use_playwright=True)
    is_spa = True

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="(/[^"]+?\.html)"[^>]*?title="([^"]*)"', html):
            url = m.group(1)
            if not url.startswith("http"):
                url = self.base_url + url
            articles.append({"title": m.group(2).strip(), "url": url})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        publish_time = None
        tm = re.search(r"(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})", html)
        if tm:
            try:
                publish_time = datetime.strptime(tm.group(1), "%Y-%m-%d %H:%M")
            except ValueError:
                pass
        content_text = ""
        cm = re.search(r'class="article_con"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url="chsi.com.cn", source_name=self.source_name,
            title=title.strip(), url=url, publish_time=publish_time,
            domain=self.domain, content_text=content_text, raw_html=html,
        )


# ---- 4.6 教育考试网 ----

class NeeaExtractor(BaseExtractor):
    domain = "教育"
    source_name = "中国教育考试网"
    base_url = "https://www.neea.edu.cn"
    list_pattern = "/html1/category/{category_id}/"
    is_spa = True

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="(/[^"]+?\.html)"[^>]*?title="([^"]*)"', html):
            url = m.group(1)
            if not url.startswith("http"):
                url = self.base_url + url
            articles.append({"title": m.group(2).strip(), "url": url})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        publish_time = None
        tm = re.search(r"(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})", html)
        if tm:
            try:
                publish_time = datetime.strptime(tm.group(1), "%Y-%m-%d %H:%M")
            except ValueError:
                pass
        content_text = ""
        cm = re.search(r'class="article_con"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url="neea.edu.cn", source_name=self.source_name,
            title=title.strip(), url=url, publish_time=publish_time,
            domain=self.domain, content_text=content_text, raw_html=html,
        )


# ---- 4.7 涉外监管信息网 ----

class JsjExtractor(BaseExtractor):
    domain = "教育"
    source_name = "教育部教育涉外监管信息网"
    base_url = "https://jsj.moe.gov.cn"
    list_pattern = "/n1/{YYYYMM}/"
    is_spa = True

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="(/[^"]+?\.html)"[^>]*?title="([^"]*)"', html):
            url = m.group(1)
            if not url.startswith("http"):
                url = self.base_url + url
            articles.append({"title": m.group(2).strip(), "url": url})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        publish_time = None
        tm = re.search(r"(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})", html)
        if tm:
            try:
                publish_time = datetime.strptime(tm.group(1), "%Y-%m-%d %H:%M")
            except ValueError:
                pass
        content_text = ""
        cm = re.search(r'class="article_con"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url="jsj.moe.gov.cn", source_name=self.source_name,
            title=title.strip(), url=url, publish_time=publish_time,
            domain=self.domain, content_text=content_text, raw_html=html,
        )


# ---- 4.8 国家法律法规数据库（SPA） ----

class FlkSpaExtractor(BaseExtractor):
    domain = "法律法规"
    source_name = "国家法律法规数据库"
    base_url = "https://flk.npc.gov.cn"
    list_pattern = "/"
    config = FetchConfig(use_playwright=True, rate_limit=1.0)
    is_spa = True

    def crawl_month(self, year: int, month: int) -> list[ArticleRecord]:
        html = self._fetch_smart(self.base_url + "/", use_playwright=True, is_spa=True)
        if not html:
            return []
        records = []
        for link in self.parse_list(html, self.base_url):
            detail_html = self._fetch(link["url"])
            if detail_html:
                record = self.parse_detail(detail_html, link["url"])
                if record:
                    records.append(record)
        # aggregateData API
        api_html = self._fetch(f"{self.base_url}/api/aggregateData")
        if api_html:
            try:
                data = json.loads(api_html)
                if isinstance(data, dict) and data.get("code") == 200:
                    logger.info(f"[{self.source_name}] API stats: {json.dumps(data.get('data', {}), ensure_ascii=False)}")
            except json.JSONDecodeError:
                pass
        return records

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="((?:https?:)?//[^"]+)"[^>]*?>([^<]+)</a>', html):
            url = m.group(1)
            title = m.group(2).strip()
            if not title or len(title) < 2:
                continue
            if url.startswith("//"):
                url = "https:" + url
            articles.append({"title": title, "url": url})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        content_text = ""
        cm = re.search(r'class="[^"]*content[^"]*"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url="flk.npc.gov.cn", source_name=self.source_name,
            title=title.strip(), url=url, domain=self.domain,
            content_text=content_text, raw_html=html,
        )


# ---- 4.9 教育部政务服务平台（SPA） ----

class ZwfwSpaExtractor(BaseExtractor):
    domain = "教育"
    source_name = "教育部政务服务平台"
    base_url = "https://zwfw.moe.gov.cn"
    list_pattern = "/"
    config = FetchConfig(use_playwright=True, rate_limit=1.0)
    is_spa = True

    def crawl_month(self, year: int, month: int) -> list[ArticleRecord]:
        html = self._fetch_smart(self.base_url + "/", use_playwright=True, is_spa=True)
        if not html:
            return []
        records = []
        for link in self.parse_list(html, self.base_url)[:10]:
            detail_html = self._fetch(link["url"])
            if detail_html:
                record = self.parse_detail(detail_html, link["url"])
                if record:
                    records.append(record)
        api_html = self._fetch(f"{self.base_url}/dynamicList")
        if api_html:
            try:
                data = json.loads(api_html)
                if isinstance(data, list):
                    logger.info(f"[{self.source_name}] dynamicList: {len(data)} items")
            except json.JSONDecodeError:
                pass
        return records

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="((?:https?:)?//[^"]+)"[^>]*?>([^<]+)</a>', html):
            url = m.group(1)
            title = m.group(2).strip()
            if not title or len(title) < 2:
                continue
            if url.startswith("//"):
                url = "https:" + url
            articles.append({"title": title, "url": url})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        content_text = ""
        cm = re.search(r'class="[^"]*content[^"]*"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        return ArticleRecord(
            source_url="zwfw.moe.gov.cn", source_name=self.source_name,
            title=title.strip(), url=url, domain=self.domain,
            content_text=content_text, raw_html=html,
        )


# ---- 4.10 中国人民银行 ----

class PbcExtractor(BaseExtractor):
    domain = "经济发展"
    source_name = "中国人民银行"
    base_url = "https://www.pbc.gov.cn"
    list_pattern = "/zhengcehuobisi/{YYYYMM}/"
    config = FetchConfig(rate_limit=1.0)

    SECTIONS = [
        "/zhengcehuobisi/125207/125213/125431/",
        "/diaochatongjisi/116219/116319/",
        "/zhengcehuobisi/125207/125227/125957/",
    ]

    def crawl_month(self, year: int, month: int) -> list[ArticleRecord]:
        all_records = []
        for section in self.SECTIONS:
            html = self._fetch(f"{self.base_url}{section}index.html")
            if not html:
                continue
            all_records.extend(self._fetch_details(self.parse_list(html, f"{self.base_url}{section}index.html")))
        return all_records

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="(\d+/\d+\.html)"[^>]*?title="([^"]*)"', html):
            base = list_url.rsplit("/", 2)[0] if "/index.html" in list_url else list_url
            articles.append({"title": m.group(2).strip(), "url": f"{base}/{m.group(1)}"})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        publish_time = None
        tm = re.search(r"(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})", html)
        if tm:
            try:
                publish_time = datetime.strptime(tm.group(1), "%Y-%m-%d %H:%M")
            except ValueError:
                pass
        content_text = ""
        cm = re.search(r'class="[^"]*content[^"]*"[^>]*>(.*?)</div>', html, re.DOTALL)
        if cm:
            content_text = self._clean_html(cm.group(1))
        pdf_links = re.findall(r'href="([^"]+\.pdf)"', html)
        if pdf_links:
            logger.info(f"[{self.source_name}] PDF: {pdf_links}")
        return ArticleRecord(
            source_url="pbc.gov.cn", source_name=self.source_name,
            title=title.strip(), url=url, publish_time=publish_time,
            domain=self.domain, content_text=content_text, raw_html=html,
        )


# ---- 4.11 裁判文书网（受限） ----

class WenshuExtractor(BaseExtractor):
    domain = "法律法规"
    source_name = "中国裁判文书网"
    base_url = "https://wenshu.court.gov.cn"
    list_pattern = "/"
    config = FetchConfig(rate_limit=2.0)

    def crawl_month(self, year: int, month: int) -> list[ArticleRecord]:
        html = self._fetch(f"{self.base_url}/website/wenshu/")
        if not html:
            logger.warning(f"[{self.source_name}] 首页不可达，跳过")
            return []
        return self._fetch_details(self.parse_list(html, self.base_url)[:5])

    def parse_list(self, html: str, list_url: str) -> list[dict]:
        articles = []
        for m in re.finditer(r'href="([^"]+)"[^>]*?>([^<]+)</a>', html):
            url = m.group(1)
            title = m.group(2).strip()
            if not title or len(title) < 3:
                continue
            if url.startswith("/"):
                url = self.base_url + url
            elif not url.startswith("http"):
                continue
            articles.append({"title": title, "url": url})
        return articles

    def parse_detail(self, html: str, url: str) -> Optional[ArticleRecord]:
        title = self._extract_by_regex(html, r"<title>([^<]+)</title>")
        if not title:
            return None
        return ArticleRecord(
            source_url="wenshu.court.gov.cn", source_name=self.source_name,
            title=title.strip(), url=url, domain=self.domain,
            content_text="[搜索接口不可用，需 JS 逆向验证码]",
            raw_html=html,
        )


# ================================================================
# 5. CMS 站点配置清单
# ================================================================

# 通用正则模板
# 策略1: 带 title 属性的链接（相对 ./ 或 / 或绝对 http）
_LINK_TITLE = r'href="((?:https?:)?(?:\.?/)?[^"]+?\.html)"[^>]*?title="([^"]*)"'
# 策略2: 无 title 属性，取标签内文本
_LINK_TEXT = r'<a[^>]*?href="((?:https?:)?(?:\.?/)?[^"]+?\.html)"[^>]*?>([^<]+)</a>'
# 策略3: content/post_{id}.html 模式
_LINK_POST = r'href="((?:https?:)?//[^"]+?/content/post_\d+\.html)"[^>]*?title="([^"]*)"'

# 正文提取正则
_BODY_ARTICLE_CON = r'class="article_con"[^>]*>(.*?)</div>'
_BODY_TRS_EDITOR = r'class="TRS_Editor"[^>]*>(.*?)</div>'
_BODY_PAGES_CONTENT = r'class="pages_content"[^>]*>(.*?)</div>'
_BODY_CONTENT_CC = r'class="[^"]*ccontent[^"]*"[^>]*>(.*?)</div>'

CMS_CONFIGS: list[CmsSiteConfig] = [
    # === 部委级（6个）— 全部 Playwright 渲染 ===
    CmsSiteConfig(domain="经济发展", source_name="国家发展改革委",
                  base_url="https://www.ndrc.gov.cn",
                  list_pages=["/xwdt/", "/xxgk/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="教育", source_name="教育部",
                  base_url="https://www.moe.gov.cn",
                  list_pages=["/jyb_xwfb/", "/jyb_xwfb/s271/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_TRS_EDITOR,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="经济发展", source_name="国家统计局",
                  base_url="https://www.stats.gov.cn",
                  list_pages=["/xw/tjxw/", "/sj/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="经济发展", source_name="商务部",
                  base_url="https://www.mofcom.gov.cn",
                  list_pages=["/xwfb/rcxwfb/index.html", "/xwfb/xwfyrth/index.html"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="文化", source_name="国家广播电视总局",
                  base_url="https://www.nrta.gov.cn",
                  list_pages=["/col/col111/index.html", "/col/col3617/index.html"],
                  list_link_regex=_LINK_TEXT, detail_content_regex=_BODY_TRS_EDITOR,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="文化", source_name="文化和旅游部",
                  base_url="https://www.mct.gov.cn",
                  list_pages=["/whzx/whyw/", "/whzx/tpxw/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),

    # === 地方政府（6个）===
    CmsSiteConfig(domain="会议发布", source_name="广东省人民政府",
                  base_url="https://www.gd.gov.cn",
                  list_pages=["/zwgk/", "/xwdt/"],
                  list_link_regex=_LINK_POST, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="广州市人民政府",
                  base_url="https://www.gz.gov.cn",
                  list_pages=["/zwgk/index.html", "/xw/zwlb/index.html"],
                  list_link_regex=_LINK_POST, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="深圳市人民政府",
                  base_url="https://www.sz.gov.cn",
                  list_pages=["/cn/xxgk/zfxxgj/zwdt/index.html"],
                  list_link_regex=_LINK_POST, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="南昌市人民政府",
                  base_url="https://www.nc.gov.cn",
                  list_pages=["/ncszf/xwdt/2021_xwdt.shtml"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="宜春市人民政府",
                  base_url="https://www.yichun.gov.cn",
                  list_pages=["/ycsrmzf/zwyw/pc/list.html"],
                  list_link_regex=_LINK_TEXT, detail_content_regex=_BODY_PAGES_CONTENT,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="樟树市人民政府",
                  base_url="https://www.zhangshu.gov.cn",
                  list_pages=["/zssrmzf/zwgkee/pc/list.html", "/zssrmzf/zsxw/pc/list.html"],
                  list_link_regex=_LINK_TEXT, detail_content_regex=_BODY_PAGES_CONTENT,
                  fetch_config=FetchConfig(use_playwright=True)),

    # === 地方人大/政协（10个）— 部分可达 ===
    CmsSiteConfig(domain="会议发布", source_name="广东人大网",
                  base_url="https://www.gdpc.gov.cn",
                  list_pages=["/gdrdw/xwdt/xinwentoutiao/index.html", "/gdrdw/zixun/dongtai/index.html"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="广东政协网",
                  base_url="https://www.gdszx.gov.cn",
                  list_pages=["/"],  # 首页即列表
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="广州人大网",
                  base_url="https://www.rd.gz.cn",
                  list_pages=["/xwdt/index.html"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="广州市政协",
                  base_url="https://www.gzzx.gov.cn",
                  list_pages=["/gzdt/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="深圳人大网",
                  base_url="https://www.szrd.gov.cn",
                  list_pages=["/v2/zx/rdyw/srd/index.html"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="深圳市政协",
                  base_url="https://www.szzx.gov.cn",
                  list_pages=["/szzx/zwhdt/"],
                  list_link_regex=_LINK_POST, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="江西人大新闻网",
                  base_url="https://www.jxrd.gov.cn",
                  list_pages=["/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="宜春市人大网",
                  base_url="https://www.ycrd.gov.cn",
                  list_pages=["/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="南昌人大新闻网",
                  base_url="https://ncsrd.gov.cn",
                  list_pages=["/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="会议发布", source_name="南昌市政协",
                  base_url="https://nczx.nc.gov.cn",
                  list_pages=["/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),

    # === 已修正非 SPA（2个）===
    CmsSiteConfig(domain="法律法规", source_name="司法部·国家行政法规库",
                  base_url="https://xzfg.moj.gov.cn",
                  list_pages=["/search2.html"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  fetch_config=FetchConfig(use_playwright=True)),
    CmsSiteConfig(domain="经济发展", source_name="财政部",
                  base_url="https://www.mof.gov.cn",
                  list_pages=["/zhengwuxinxi/"],
                  list_link_regex=_LINK_TITLE, detail_content_regex=_BODY_ARTICLE_CON,
                  encoding="gbk", fetch_config=FetchConfig(use_playwright=True)),
]


# ================================================================
# 6. 调度器
# ================================================================


class Pipeline:
    """管理所有 extractor，按时间范围抓取，增量 JSONL 输出。"""

    def __init__(self) -> None:
        self._extractors: list[BaseExtractor] = []
        self._seen_urls: set[str] = set()

    def register(self, extractor: BaseExtractor) -> None:
        self._extractors.append(extractor)

    def crawl(self, start_year: int, start_month: int,
              end_year: int | None = None, end_month: int | None = None,
              output_path: str | None = None) -> list[ArticleRecord]:
        now = datetime.now()
        end_year = end_year or now.year
        end_month = end_month or now.month
        all_records = []
        for ext in self._extractors:
            logger.info(f"=== [{ext.source_name}] {start_year}-{start_month:02d} ~ {end_year}-{end_month:02d} ===")
            # 设置逐篇回调
            if output_path:
                ext._on_article = lambda r, op=output_path: self._write_one(r, op)
            try:
                records = ext.crawl_range(start_year, start_month, end_year, end_month)
                new_records = [r for r in records if r.url not in self._seen_urls]
                self._seen_urls.update(r.url for r in new_records)
                all_records.extend(new_records)
                logger.info(f"[{ext.source_name}] {len(new_records)} 篇（去重后）")
            except Exception as e:
                logger.error(f"[{ext.source_name}] 失败: {e}")
        return all_records

    def crawl_recent(self, months: int = 1) -> list[ArticleRecord]:
        now = datetime.now()
        total = now.year * 12 + now.month - 1 - months
        return self.crawl(total // 12, total % 12 + 1, now.year, now.month)

    def save_jsonl(self, records: list[ArticleRecord], path: str) -> None:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with open(path, "a", encoding="utf-8") as f:
            for r in records:
                f.write(json.dumps(r.to_dict(), ensure_ascii=False, default=str) + "\n")
        logger.info(f"Appended {len(records)} records to {path}")

    @staticmethod
    def _write_one(record: ArticleRecord, path: str) -> None:
        """逐篇写入，不缓存。"""
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps(record.to_dict(), ensure_ascii=False, default=str) + "\n")

    def save_json(self, records: list[ArticleRecord], path: str) -> None:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump([r.to_dict() for r in records], f, ensure_ascii=False, indent=2, default=str)
        logger.info(f"Saved {len(records)} records to {path}")

    def load_seen_urls(self, jsonl_path: str) -> int:
        if not Path(jsonl_path).exists():
            return 0
        count = 0
        with open(jsonl_path, encoding="utf-8") as f:
            for line in f:
                try:
                    obj = json.loads(line)
                    if "url" in obj:
                        self._seen_urls.add(obj["url"])
                        count += 1
                except json.JSONDecodeError:
                    continue
        logger.info(f"Resumed {count} seen URLs from {jsonl_path}")
        return count

    def stats(self) -> dict:
        return {
            "extractors": len(self._extractors),
            "seen_urls": len(self._seen_urls),
            "sources": [ext.source_name for ext in self._extractors],
        }

    def close_all(self) -> None:
        for ext in self._extractors:
            try:
                ext.close()
            except Exception:
                pass


# ================================================================
# 7. 注册所有 extractor
# ================================================================


def register_all(pipeline: Pipeline) -> None:
    """注册全部 36 个 extractor。"""
    # CMS 批量（24 个）
    for cfg in CMS_CONFIGS:
        pipeline.register(CmsExtractor(cfg))

    # 特殊结构（6 个）
    pipeline.register(GovExtractor())
    pipeline.register(Military81Extractor())
    pipeline.register(CcdiExtractor())
    pipeline.register(ChsiExtractor())
    pipeline.register(NeeaExtractor())
    pipeline.register(JsjExtractor())

    # SPA（2 个）
    pipeline.register(FlkSpaExtractor())
    pipeline.register(ZwfwSpaExtractor())

    # 数字 ID（2 个）
    pipeline.register(PbcExtractor())
    pipeline.register(WenshuExtractor())

    # 自定义（1 个）
    pipeline.register(MiitExtractor())


# ================================================================
# 8. CLI 入口
# ================================================================


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser(
        description="政府网站政策监控抓取器",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例:
  python gov_monitor.py                    抓取最近 1 个月
  python gov_monitor.py --months 3         抓取最近 3 个月
  python gov_monitor.py --start 2024-01    从 2024年1月 开始抓取
  python gov_monitor.py --list             列出所有已注册站点
        """,
    )
    parser.add_argument("--months", type=int, default=1, help="抓取最近 N 个月（默认 1）")
    parser.add_argument("--start", type=str, help="起始年月，格式 YYYY-MM")
    parser.add_argument("--end", type=str, help="结束年月，格式 YYYY-MM（默认当前月）")
    parser.add_argument("--output", type=str, default="output/articles.jsonl", help="输出文件路径")
    parser.add_argument("--list", action="store_true", help="列出所有已注册站点后退出")
    parser.add_argument("--verbose", "-v", action="store_true", help="详细日志")
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
        datefmt="%H:%M:%S",
    )

    pipeline = Pipeline()

    # 断点续抓
    out_file = str(Path(__file__).parent / args.output) if not Path(args.output).is_absolute() else args.output
    pipeline.load_seen_urls(out_file)

    register_all(pipeline)

    if args.list:
        stats = pipeline.stats()
        print(f"\n已注册 {stats['extractors']} 个站点:\n")
        for i, name in enumerate(stats["sources"], 1):
            print(f"  {i:2d}. {name}")
        print()
        return

    stats = pipeline.stats()
    logger.info(f"已注册 {stats['extractors']} 个 extractor，已抓取 {stats['seen_urls']} 条 URL")

    try:
        if args.start:
            start_year, start_month = map(int, args.start.split("-"))
            end_year = end_month = None
            if args.end:
                end_year, end_month = map(int, args.end.split("-"))
            records = pipeline.crawl(start_year, start_month, end_year, end_month, output_path=out_file)
        else:
            records = pipeline.crawl_recent(months=args.months)

        print(f"\n{'='*50}")
        print(f"Total: {len(records)} new articles")
        print(f"Output: {out_file}")
        print(f"{'='*50}")
    finally:
        pipeline.close_all()


if __name__ == "__main__":
    main()
