# 中国政府权威信息源 · Fetch 逻辑文档

> 生成时间：2026-10-22
> 代理配置：HTTP_PROXY/HTTPS_PROXY = `http://10.89.122.10:13873`
> 公共请求头：User-Agent = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150.0.0.0`
> 公共编码：UTF-8
> 公共超时：15s（连接）+ 30s（读取）

---

## 一、国家政策

### 1. 中国政府网
| 字段 | 值 |
|---|---|
| 领域 | 国家政策 |
| 机构 | 中国政府网（国务院办公厅） |
| URL | `https://www.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 可能 301 → `https://www.gov.cn/` |
| 反爬策略 | 基础 CDN 防护（阿里云），正常浏览器 UA 即可 |
| 关键子路径 | `/zhengce/` 政策文件库、`/yaowen/` 要闻 |
| 注意事项 | 首页较大（~500KB），建议按子路径定向抓取；支持 RSS |

### 2. 国家发展改革委
| 字段 | 值 |
|---|---|
| 领域 | 国家政策 / 经济发展 |
| 机构 | 中华人民共和国国家发展和改革委员会 |
| URL | `https://www.ndrc.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础 WAF，正常 UA 即可 |
| 关键子路径 | `/fzggw/` 发改工作、`/xwzx/` 新闻中心、`/zcfb/` 政策发布 |
| 注意事项 | 部分子页面使用动态加载（AJAX），直接 GET 可能获取不到完整列表 |

---

## 二、经济发展

### 3. 财政部
| 字段 | 值 |
|---|---|
| 领域 | 经济发展 |
| 机构 | 中华人民共和国财政部 |
| URL | `https://www.mof.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/zhengce/` 政策、`/shuju/` 数据 |
| 注意事项 | 部分老旧页面编码为 GBK，需检测 `<meta charset>` 动态选择解码 |

### 4. 中国人民银行
| 字段 | 值 |
|---|---|
| 领域 | 经济发展 |
| 机构 | 中国人民银行（央行） |
| URL | `https://www.pbc.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 中等，有频率限制 |
| 关键子路径 | `/zhengcehuobisi/` 货币政策、`/diaochatongjisi/` 调查统计 |
| 注意事项 | 货币政策执行报告为 PDF 附件，需单独下载链接 |

### 5. 商务部
| 字段 | 值 |
|---|---|
| 领域 | 经济发展 |
| 机构 | 中华人民共和国商务部 |
| URL | `https://www.mofcom.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/article/` 文章、`/zwgk/` 政务公开 |
| 注意事项 | 网站结构较扁平，文章列表分页参数为 `page` |

### 6. 工业和信息化部
| 字段 | 值 |
|---|---|
| 领域 | 经济发展 |
| 机构 | 中华人民共和国工业和信息化部 |
| URL | `https://www.miit.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础 WAF |
| 关键子路径 | `/zwgk/` 政务公开、`/jgsj/` 数据 |
| 注意事项 | 运行监测数据按月发布，页面结构定期微调 |

### 7. 国家统计局
| 字段 | 值 |
|---|---|
| 领域 | 经济发展 |
| 机构 | 中华人民共和国国家统计局 |
| URL | `https://www.stats.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/sj/` 数据查询、`/tjsj/` 统计数据 |
| 注意事项 | 数据发布有固定日历，非发布日页面内容变化小 |

### 8. 国家数据发布库
| 字段 | 值 |
|---|---|
| 领域 | 经济发展 |
| 机构 | 国家统计局·国家数据 |
| URL | `https://data.stats.gov.cn` |
| 请求方法 | GET（页面）/ POST（API 查询） |
| 预期 Content-Type | text/html（页面）/ application/json（API） |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | **较强**，API 有 token/签名校验 |
| 关键子路径 | `/easyquery.htm` 查询入口、`/api` API 端点 |
| 注意事项 | 直接 GET 首页可获取页面框架，但数据查询需走 POST API 并携带 `m` 参数（加密）；建议优先用 `stats.gov.cn` 的静态数据页面 |

---

## 三、法律法规

### 9. 国家法律法规数据库
| 字段 | 值 |
|---|---|
| 领域 | 法律法规 |
| 机构 | 全国人民代表大会·国家法律法规数据库 |
| URL | `https://flk.npc.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护，搜索接口有频率限制 |
| 关键子路径 | `/fl.html` 法律分类浏览 |
| 注意事项 | 法律全文以 HTML 页面展示，结构规范，适合解析 |

### 10. 司法部·国家行政法规库
| 字段 | 值 |
|---|---|
| 领域 | 法律法规 |
| 机构 | 中华人民共和国司法部 |
| URL | `https://xzfg.moj.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/search.html` 检索页 |
| 注意事项 | 专门查询国务院行政法规全文，页面结构较简单 |

### 11. 国家规章库（特殊）
| 字段 | 值 |
|---|---|
| 领域 | 法律法规 |
| 机构 | 中国政府网·国家规章库 |
| URL | **无独立域名**，入口在 `https://www.gov.cn/zhengce/xxgk/guizhang/` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 同中国政府网 |
| 注意事项 | 作为中国政府网子路径处理，fetch 逻辑同 www.gov.cn |
| 当前状态 | ⛔ **不可达**（2026-10-22 验证：404，路径已失效，浏览器也无法访问） |

### 12. 中国裁判文书网
| 字段 | 值 |
|---|---|
| 领域 | 法律法规 |
| 机构 | 最高人民法院·中国裁判文书网 |
| URL | `https://wenshu.court.gov.cn` |
| 请求方法 | GET（页面）/ POST（搜索） |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | **强**，有验证码、请求签名、IP 频率限制 |
| 关键子路径 | `/website/wenshu/` 文书检索 |
| 注意事项 | 搜索接口有复杂的加密参数（`_requestToken` 等），直接 GET 首页可访问但搜索需处理 JS 逆向；建议优先用法律法规数据库替代 |

---

## 四、军事

### 13. 中华人民共和国国防部
| 字段 | 值 |
|---|---|
| 领域 | 军事 |
| 机构 | 中华人民共和国国防部 |
| URL | `https://www.mod.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/gfbw/` 国防部发布、`/jsdt/` 军事动态 |
| 注意事项 | 内容更新频率较低，页面结构稳定 |
| 当前状态 | ⛔ **不可达**（2026-10-22 验证：Schannel SSL 失败，浏览器也无法访问） |

### 14. 中国军网
| 字段 | 值 |
|---|---|
| 领域 | 军事 |
| 机构 | 解放军报社·中国军网 |
| URL | `https://www.81.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 可能 → `https://www.81.cn/index.htm` |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/xwzx/` 新闻中心、`/zt/` 专题 |
| 注意事项 | 军事新闻为主，部分内容有访问权限限制 |

---

## 五、文化

### 15. 文化和旅游部
| 字段 | 值 |
|---|---|
| 领域 | 文化 |
| 机构 | 中华人民共和国文化和旅游部 |
| URL | `https://www.mct.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/zwgk/` 政务公开、`/zcfg/` 政策法规 |
| 注意事项 | 页面结构标准，无特殊反爬 |

### 16. 国家文物局
| 字段 | 值 |
|---|---|
| 领域 | 文化 |
| 机构 | 国家文物局 |
| URL | `https://www.ncha.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/col/colXXX/` 栏目页（数字 ID） |
| 注意事项 | 使用政府网站统一模板，栏目 URL 为数字 ID 格式 |
| 当前状态 | ⛔ **不可达**（2026-10-22 验证：连接被远程关闭，浏览器也无法访问） |

### 17. 国家广播电视总局
| 字段 | 值 |
|---|---|
| 领域 | 文化 |
| 机构 | 国家广播电视总局 |
| URL | `https://www.nrta.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/col/colXXX/` 栏目页 |
| 注意事项 | 同政府网站统一模板，结构规范 |

---

## 六、教育

### 18. 教育部
| 字段 | 值 |
|---|---|
| 领域 | 教育 |
| 机构 | 中华人民共和国教育部 |
| URL | `https://www.moe.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/jyb_xxgk/` 信息公开、`/jyb_xwfb/` 新闻发布 |
| 注意事项 | 政策文件多为 PDF 附件，HTML 页面为摘要 |

### 19. 教育部政务服务平台
| 字段 | 值 |
|---|---|
| 领域 | 教育 |
| 机构 | 教育部·政务服务平台 |
| URL | `https://zwfw.moe.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护，部分服务需登录 |
| 关键子路径 | `/portal/` 门户首页 |
| 注意事项 | 办事服务类网站，静态内容有限，核心功能需交互 |

### 20. 国家留学网（国家留学基金委）
| 字段 | 值 |
|---|---|
| 领域 | 教育 |
| 机构 | 国家留学基金管理委员会 |
| URL | `https://www.csc.edu.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/article/` 文章列表、`/chuguo/` 出国留学 |
| 注意事项 | 奖学金项目信息按年度更新，页面结构稳定 |
| 当前状态 | ⛔ **不可达**（2026-10-22 验证：412 Precondition Failed，浏览器也无法访问） |

### 21. 中国教育考试网
| 字段 | 值 |
|---|---|
| 领域 | 教育 |
| 机构 | 教育部教育考试院 |
| URL | `https://www.neea.edu.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/html1/category/` 分类目录 |
| 注意事项 | 考试报名期间访问量激增，服务器可能限流 |

### 22. 学信网
| 字段 | 值 |
|---|---|
| 领域 | 教育 |
| 机构 | 教育部学生服务与素质发展中心 |
| URL | `https://www.chsi.com.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | **较强**，有验证码和频率限制 |
| 关键子路径 | `/xlcx/` 学历查询、`/kyzx/` 考研专区 |
| 注意事项 | 核心查询功能需验证码，静态页面可正常访问 |

### 23. 教育部教育涉外监管信息网
| 字段 | 值 |
|---|---|
| 领域 | 教育 |
| 机构 | 教育部·教育涉外监管信息网 |
| URL | `https://jsj.moe.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/n1/` 国内新闻、`/n2/` 国外动态 |
| 注意事项 | 中外合作办学名单为静态页面，适合抓取 |

---

## 附录：公共 Fetch 代码模板

```python
import urllib.request
import os
import ssl

# 代理配置（同 gold_monitor.py）
os.environ["HTTP_PROXY"] = "http://10.89.122.10:13873"
os.environ["HTTPS_PROXY"] = "http://10.89.122.10:13873"

def fetch_gov_site(url: str, timeout: int = 15) -> tuple[int, str, float]:
    """
    获取政府网站页面内容。
    返回 (状态码, 响应文本, 耗时秒数)。
    """
    import time
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150.0.0.0",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9",
    }
    req = urllib.request.Request(url, headers=headers)
    start = time.time()
    try:
        ctx = ssl.create_default_context()
        resp = urllib.request.urlopen(req, timeout=timeout, context=ctx)
        raw = resp.read()
        # 尝试 UTF-8，失败回退 GBK
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            text = raw.decode("gbk")
        elapsed = time.time() - start
        return resp.status, text, elapsed
    except Exception as e:
        elapsed = time.time() - start
        raise
```

### 反爬强度分级

| 等级 | 网站 | 策略 |
|---|---|---|
| 🟢 基础 | gov.cn, ndrc, mof, mofcom, miit, stats, mod, 81, mct, ncha, nrta, moe, zwfw.moe, csc, neea, jsj.moe | 正常 UA + 合理频率即可 |
| 🟡 中等 | pbc.gov.cn, flk.npc.gov.cn, xzfg.moj.gov.cn | 需控制频率，避免并发 |
| 🔴 较强 | data.stats.gov.cn, chsi.com.cn | API 需签名/验证码，静态页面可访问 |
| ⛔ 强 | wenshu.court.gov.cn | 搜索需 JS 逆向，建议用 flk.npc.gov.cn 替代 |

---

## 七、会议发布（全国性 + 地方性）

> 核心原则：政府会议看政府门户，人大会议看人大网，政协会议看政协网，三者不可相互替代。

### 7.1 全国性会议

| 会议类型 | 核心发布网址 | 说明 |
|---|---|---|
| 中央政治局会议 | `https://www.gov.cn`（"头条"频道） | 单篇通稿形式，按时间检索 |
| 中央政治局常委会会议 | 同上，中国政府网 | 与政治局会议同属党中央高层会议 |
| 中央经济工作会议 | `https://www.gov.cn` | 年度最高规格经济会议，全文通稿 |
| 中央纪委全会 | `https://www.ccdi.gov.cn` | 中央纪委国家监委网站，"会议资料"+"图解"栏目 |
| 国务院常务会议 | `https://www.gov.cn`（国务院常务会议栏目） | 每周/每两周一次，按时间检索 |
| 全国人民代表大会会议 | `https://www.npc.gov.cn` | 每年3月，专题页面：议程/文件/直播 |
| 全国人大常委会会议 | `https://www.npc.gov.cn`（"常委会会议"栏目） | 一般每两月一次，立法审议 |
| 全国政协全体会议 | `https://www.cppcc.gov.cn` | 每年3月，专题页面 |
| 全国政协常委会/主席会议 | `https://www.cppcc.gov.cn`（相关栏目） | 政协日常运作会议 |
| 国新办新闻发布会 | `https://www.scio.gov.cn` | 政策新闻发布会集中出口 |

#### 全国性会议 · 新增网址 Fetch 逻辑

##### 24. 中央纪委国家监委网站
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 纪检监察 |
| 机构 | 中央纪委国家监委 |
| URL | `https://www.ccdi.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/toutiao/` 头条、`/special/` 专题 |
| 注意事项 | 会议资料和公报以专题页形式集中发布 |

##### 25. 中国人大网
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 立法 |
| 机构 | 全国人民代表大会 |
| URL | `https://www.npc.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/npc/cwhhy/` 常委会会议、`/npc/rdhhy/` 人代会 |
| 注意事项 | 法律草案征求意见在独立子站 `flk.npc.gov.cn` |
| 当前状态 | ⛔ **不可达**（2026-10-22 验证：TLS 握手失败，浏览器也无法访问） |

##### 26. 中国政协网
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 政协 |
| 机构 | 中国人民政治协商会议全国委员会 |
| URL | `https://www.cppcc.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/zxww/` 政协要闻、`/zxtz/` 政协头条 |
| 注意事项 | 全体会议期间设专题页面 |
| 当前状态 | ⛔ **不可达**（2026-10-22 验证：Schannel SSL 失败，浏览器也无法访问） |

##### 27. 国务院新闻办公室
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 新闻发布 |
| 机构 | 国务院新闻办公室 |
| URL | `https://www.scio.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/xwfbh/` 新闻发布会、`/zt/` 专题 |
| 注意事项 | 发布会实录含文字+图片，适合结构化提取 |
| 当前状态 | ⛔ **不可达**（2026-10-22 验证：证书信任链断裂，浏览器也无法访问） |

### 7.2 地方性会议（广东 · 广州 · 深圳 · 江西 · 宜春 · 南昌）

| 地区 | 会议类型 | 网址 | 说明 |
|---|---|---|---|
| 广东省 | 政府常务会议 | `https://www.gd.gov.cn` | 检索"省政府常务会议" |
| 广东省 | 人大会议 | `https://www.gdpc.gov.cn` | "会议报道"栏目 |
| 广东省 | 政协会议 | `https://www.gdszx.gov.cn` | 广东政协网 |
| 广州市 | 政府常务会议 | `https://www.gz.gov.cn` | 按年份/届次专栏，含"一图读懂" |
| 广州市 | 人大会议 | `https://www.rd.gz.cn` | "大会要闻"栏目 |
| 广州市 | 政协会议 | `https://www.gzzx.gov.cn` | 全会专题页面 |
| 深圳市 | 政府常务会议 | `https://www.sz.gov.cn` | 按届次编号列表 |
| 深圳市 | 人大会议 | `https://www.szrd.gov.cn` | 深圳人大网 |
| 深圳市 | 政协会议 | `https://www.szzx.gov.cn` | 政协深圳市委员会 |
| 江西省 | 政府常务会议 | `https://www.jiangxi.gov.cn` | 检索"省政府常务会议" |
| 江西省 | 人大会议 | `https://www.jxrd.gov.cn` | "常委会会议"专栏 |
| 江西省 | 政协会议 | **无独立域名**，从省政府门户或江西人大网首页友情链接进入 | 需通过关联入口 |
| 宜春市 | 政府常务会议 | `https://www.yichun.gov.cn` | "政府信息公开—政府会议"栏目 |
| 宜春市 | 人大会议 | `https://www.ycrd.gov.cn` | 人代会及常委会会议报道 |
| 宜春市 | 政协会议 | `https://www.zxyc.gov.cn` | 主席会议、常委会会议 |
| 南昌市 | 政府常务会议 | `https://www.nc.gov.cn` | "常务会议"栏目 |
| 南昌市 | 人大会议 | `https://ncsrd.gov.cn` | "人民代表大会会议""人大要闻" |
| 南昌市 | 政协会议 | `https://nczx.nc.gov.cn` | 南昌市政协 |
| **江西樟树市** | **政府常务会议** | `https://www.zhangshu.gov.cn/zssrmzf/zfhy1d/pc/list.html` | 按"第X次常务会议"编号，路径含 `zfhy1d` |
| **江西樟树市** | **人大会议** | `https://www.zhangshu.gov.cn`（站内检索） | **无独立人大官网**，人代会/常委会报道在政府网站新闻栏目 |
| **江西樟树市** | **政协会议** | `https://www.zhangshu.gov.cn`（站内检索）+ 微信公众号 | **无独立政协官网**，部分日常会议通过"樟树政协"公众号发布 |

#### 地方性会议 · 新增网址 Fetch 逻辑

##### 28. 广东省人民政府
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政府 |
| 机构 | 广东省人民政府 |
| URL | `https://www.gd.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/zwgk/` 政务公开、`/gkmlpt/` 政府信息公开平台 |
| 注意事项 | 常务会议按届次编号，页面结构规范 |

##### 29. 广东人大网
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方人大 |
| 机构 | 广东省人民代表大会常务委员会 |
| URL | `https://www.gdpc.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/gzdt/hybd/` 会议报道 |
| 注意事项 | 地方人大网站结构类似全国人大网 |

##### 30. 广东政协网
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政协 |
| 机构 | 政协广东省委员会 |
| URL | `https://www.gdszx.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 注意事项 | 地方政协网站结构类似全国政协网 |

##### 31. 广州市人民政府
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政府 |
| 机构 | 广州市人民政府 |
| URL | `https://www.gz.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/zwgk/` 政务公开、`/hdjl/` 互动交流 |
| 注意事项 | 常务会议专栏含"一图读懂"可视化摘要 |

##### 32. 广州人大网
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方人大 |
| 机构 | 广州市人民代表大会常务委员会 |
| URL | `https://www.rd.gz.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 注意事项 | 市级人大网站，结构规范 |

##### 33. 广州市政协
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政协 |
| 机构 | 政协广州市委员会 |
| URL | `https://www.gzzx.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 注意事项 | 全会专题页面发布议程、文件、提案 |

##### 34. 深圳市人民政府（深圳政府在线）
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政府 |
| 机构 | 深圳市人民政府 |
| URL | `https://www.sz.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/cn/xxgk/zfxxgj/zwdt/` 政务动态 |
| 注意事项 | 常务会议按"市政府七届XX次"编号，格式统一 |

##### 35. 深圳人大网
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方人大 |
| 机构 | 深圳市人民代表大会常务委员会 |
| URL | `https://www.szrd.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 注意事项 | 市级人大网站 |

##### 36. 深圳市政协
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政协 |
| 机构 | 政协深圳市委员会 |
| URL | `https://www.szzx.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 注意事项 | 市级政协网站 |

##### 37. 江西省人民政府
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政府 |
| 机构 | 江西省人民政府 |
| URL | `https://www.jiangxi.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/col/colXXX/` 栏目页 |
| 注意事项 | 省级政府网站统一模板 |
| 当前状态 | ⛔ **不可达**（2026-10-22 验证：连接超时，浏览器也无法访问） |

##### 38. 江西人大新闻网
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方人大 |
| 机构 | 江西省人民代表大会常务委员会 |
| URL | `https://www.jxrd.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/cwhhy/` 常委会会议 |
| 注意事项 | 按届次列出会议 |

##### 39. 宜春市人民政府
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政府 |
| 机构 | 宜春市人民政府 |
| URL | `https://www.yichun.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/ycsrmzf/` 政府信息公开 |
| 注意事项 | 按"第X次常务会议"编号列出 |

##### 40. 宜春市人大网
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方人大 |
| 机构 | 宜春市人民代表大会常务委员会 |
| URL | `https://www.ycrd.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 注意事项 | 市级人大网站 |

##### 41. 宜春市政协
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政协 |
| 机构 | 政协宜春市委员会 |
| URL | `https://www.zxyc.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 注意事项 | 主席会议、常委会会议 |
| 当前状态 | ⛔ **不可达**（2026-10-22 验证：Schannel SSL 失败，浏览器也无法访问） |

##### 42. 南昌市人民政府
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政府 |
| 机构 | 南昌市人民政府 |
| URL | `https://www.nc.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/ncsrmzf/` 政府信息公开 |
| 注意事项 | 按"市政府召开20XX年第X次常务会议"编号 |

##### 43. 南昌人大新闻网
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方人大 |
| 机构 | 南昌市人民代表大会常务委员会 |
| URL | `https://ncsrd.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 注意事项 | 市级人大网站 |

##### 44. 南昌市政协
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 地方政协 |
| 机构 | 政协南昌市委员会 |
| URL | `https://nczx.nc.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 注意事项 | 市级政协网站，挂载在 nc.gov.cn 子域名下 |

##### 45. 樟树市人民政府
| 字段 | 值 |
|---|---|
| 领域 | 会议发布 / 县级政府 |
| 机构 | 樟树市人民政府 |
| URL | `https://www.zhangshu.gov.cn` |
| 请求方法 | GET |
| 预期 Content-Type | text/html; charset=utf-8 |
| 预期状态码 | 200 |
| 重定向 | 无 |
| 反爬策略 | 基础防护 |
| 关键子路径 | `/zssrmzf/zfhy1d/pc/list.html` 政府会议列表、`/zssrmzf/xwzx/` 新闻中心 |
| 注意事项 | **县级市无独立人大/政协官网**，三类会议信息均集中在政府门户。人大会议站内检索"市人大常委会会议"；政协部分日常会议通过"樟树政协"微信公众号（mp.weixin.qq.com）发布，需双渠道覆盖 |

### 7.3 会议网址 · 反爬强度

| 等级 | 网站 | 策略 |
|---|---|---|
| 🟢 基础 | ccdi.gov.cn, npc.gov.cn, cppcc.gov.cn, scio.gov.cn, gd.gov.cn, gdpc.gov.cn, gdszx.gov.cn, gz.gov.cn, rd.gz.cn, gzzx.gov.cn, sz.gov.cn, szrd.gov.cn, szzx.gov.cn, jiangxi.gov.cn, jxrd.gov.cn, yichun.gov.cn, ycrd.gov.cn, zxyc.gov.cn, nc.gov.cn, ncsrd.gov.cn, nczx.nc.gov.cn, zhangshu.gov.cn | 正常 UA + 合理频率即可 |

> **注意**：江西省政协无独立域名，需从 `www.jiangxi.gov.cn` 或 `www.jxrd.gov.cn` 首页友情链接进入。
> **樟树市特殊说明**：县级市无独立人大/政协官网，三类会议信息均集中在 `www.zhangshu.gov.cn`；政协日常会议部分通过"樟树政协"微信公众号发布，完整覆盖需双渠道。

---

## 9. 内容获取与历史检索路径

> 基于 2026-10-22 对 36 个可访问网站首页 HTML 的导航分析结果。
> 不可达网站（9个）一并列出，标注"⛔ 不可达"。

### 9.1 通用 URL 模式总结

| 模式 | 适用网站数 | 列表页特征 | 文章详情特征 | 历史检索方式 |
|---|---|---|---|---|
| **模式1：标准政府 CMS** | 23 | `/{category}/index.html` 或 `/{category}/liebiao/` | `/{category}/{YYYYMM}/t{YYYYMMDD}_{id}.html` | 按月目录 `/{category}/{YYYYMM}/` |
| **模式2：数字 ID 路径** | 2 | `/{category}/{数字ID}/{数字ID}/index.html` | 同路径模式，含数字 ID 层级 | 按数字 ID 目录回溯 |
| **模式3：SPA/JS 渲染** | 5 | 首页几乎无 `<a>` 链接，内容由 JS 动态加载 | API 返回 JSON，前端渲染 | 2 个 Playwright 可达，1 个不可达，2 个非 SPA 已修正 |
| **模式4：特殊结构** | 6 | 各有独立路径体系，非统一模板 | 各异 | 各异，见各网站详述 |

### 9.2 各网站具体路径

#### 模式1：标准政府 CMS（23个）

| # | 域名 | 内容获取路径 | 历史内容路径 | 摸索过程 |
|---|---|---|---|---|
| 1 | www.ndrc.gov.cn | `/fzggw/` 发改工作、`/xwzx/` 新闻中心 | `/fzggw/{YYYYMM}/`、`/xwzx/{YYYYMM}/` | 首页导航含"发改工作""新闻中心"等栏目，链接指向 `/{category}/` 索引页，文章 URL 含 `t{YYYYMMDD}_{id}` 模式 |
| 2 | www.moe.gov.cn | `/jyb_xxgk/` 信息公开、`/jyb_xwfb/` 新闻发布 | `/jyb_xxgk/{YYYYMM}/`、`/jyb_xwfb/{YYYYMM}/` | 首页含信息公开、新闻发布入口，文章 URL 符合 `t{YYYYMMDD}_{id}` 模板 |
| 3 | www.stats.gov.cn | `/sj/` 数据查询、`/tjsj/` 统计数据 | `/sj/{YYYYMM}/`、`/tjsj/{YYYYMM}/` | 首页导航"数据""统计"栏目，数据发布有固定日历 |
| 4 | www.miit.gov.cn | `/zwgk/` 政务公开、`/jgsj/` 数据 | `/zwgk/{YYYYMM}/`、`/jgsj/{YYYYMM}/` | 首页含"政务公开""运行监测"入口，按月发布 |
| 5 | www.mofcom.gov.cn | `/article/` 文章、`/zwgk/` 政务公开 | `/article/{YYYYMM}/`，分页参数 `?page=N` | 首页文章列表含分页，URL 结构扁平 |
| 6 | www.nrta.gov.cn | `/col/colXXX/` 栏目页（数字 ID） | `/col/colXXX/{YYYYMM}/` | 政府网站统一模板，栏目 URL 为 `col_数字ID` 格式 |
| 7 | www.mct.gov.cn | `/zwgk/` 政务公开、`/zcfg/` 政策法规 | `/zwgk/{YYYYMM}/`、`/zcfg/{YYYYMM}/` | 首页导航含"政务公开""政策法规"，结构标准 |
| 8 | www.gd.gov.cn | `/zwgk/` 政务公开、`/gkmlpt/` 政府信息公开平台 | `/zwgk/{YYYYMM}/` | 首页含政务公开入口，常务会议按届次编号 |
| 9 | www.gz.gov.cn | `/zwgk/` 政务公开、`/hdjl/` 互动交流 | `/zwgk/{YYYYMM}/` | 首页含政务公开入口，常务会议专栏含"一图读懂" |
| 10 | www.sz.gov.cn | `/cn/xxgk/zfxxgj/zwdt/` 政务动态 | `/cn/xxgk/zfxxgj/zwdt/{YYYYMM}/` | 首页含"政务动态"入口，常务会议按"七届XX次"编号 |
| 11 | www.nc.gov.cn | `/ncsrmzf/` 政府信息公开 | `/ncsrmzf/{YYYYMM}/` | 首页含政府信息公开入口，常务会议按"第X次"编号 |
| 12 | www.yichun.gov.cn | `/ycsrmzf/` 政府信息公开 | `/ycsrmzf/{YYYYMM}/` | 首页含政府信息公开入口，常务会议按"第X次"编号 |
| 13 | www.zhangshu.gov.cn | `/zssrmzf/xwzx/` 新闻中心、`/zssrmzf/zfhy1d/pc/list.html` 政府会议列表 | `/zssrmzf/xwzx/{YYYYMM}/` | 县级市政府门户，会议列表为独立 PC 端页面，含分页参数 |
| 14 | www.gdpc.gov.cn | `/gzdt/hybd/` 会议报道 | `/gzdt/hybd/{YYYYMM}/` | 地方人大网站，结构类似全国人大网，含"会议报道"栏目 |
| 15 | www.gdszx.gov.cn | 首页栏目列表 | 按月目录 | 地方政协网站，结构类似全国政协网 |
| 16 | www.rd.gz.cn | 首页"大会要闻"栏目 | 按月目录 | 市级人大网站，含"大会要闻"栏目 |
| 17 | www.gzzx.gov.cn | 首页全会专题入口 | 按届次/年份目录 | 市级政协网站，全会期间设专题页面 |
| 18 | www.szrd.gov.cn | 首页栏目列表 | 按月目录 | 市级人大网站 |
| 19 | www.szzx.gov.cn | 首页栏目列表 | 按月目录 | 市级政协网站 |
| 20 | www.jxrd.gov.cn | `/cwhhy/` 常委会会议 | `/cwhhy/{YYYYMM}/` | 省级人大网站，按届次列出会议 |
| 21 | www.ycrd.gov.cn | 首页栏目列表 | 按月目录 | 市级人大网站 |
| 22 | ncsrd.gov.cn | 首页"人民代表大会会议""人大要闻" | 按月目录 | 市级人大网站 |
| 23 | nczx.nc.gov.cn | 首页栏目列表 | 按月目录 | 市级政协网站，挂载在 nc.gov.cn 子域名下 |

#### 模式2：数字 ID 路径（2个）

| # | 域名 | 内容获取路径 | 历史内容路径 | 摸索过程 |
|---|---|---|---|---|
| 24 | www.pbc.gov.cn | `/zhengcehuobisi/` 货币政策、`/diaochatongjisi/` 调查统计 | `/{category}/{数字ID}/{数字ID}/index.html` 逐级回溯 | 首页导航含多级数字 ID 目录，货币政策执行报告为 PDF 附件 |
| 25 | wenshu.court.gov.cn | `/website/wenshu/` 文书检索 | POST 搜索接口（需 `_requestToken` 等加密参数） | 首页可访问但搜索需 JS 逆向；建议优先用 flk.npc.gov.cn 替代 |

#### 模式3：SPA/JS 渲染（5个）— API 逆向结果

> 2026-10-22 逆向分析：下载各站 JS bundle，提取 API 端点。
> 结论：5 个中仅 3 个是真 SPA，2 个是重定向页（已修正为模式1）。

##### 3a. 真 SPA — Playwright 渲染成功（2个）

> 2026-10-23 Playwright + 本机 Edge (`channel="msedge"`, headless) 验证。

| # | 域名 | 原始 HTML | 渲染后 HTML | 链接数 | API 可用性 | 搜索 |
|---|---|---|---|---|---|---|
| 27 | flk.npc.gov.cn | 534B | 29KB | 4 | aggregateData/enumData/wjConfig ✅ | ❌ 需验证码 |
| 29 | zwfw.moe.gov.cn | 5.4KB | 67KB | 16 | dynamicList/dynamicDetail ✅ | ✅ `/search` |

**flk.npc.gov.cn 导航链接**：法律草案征求意见(npc.gov.cn/flcaw)、备案审查(npc.gov.cn/fgba)、国家规章库(gov.cn)、外交条约数据库(treaty.mfa.gov.cn)

**zwfw.moe.gov.cn 导航链接**：国家政务服务平台、教育部官网、办事指南、服务信息、地方专区、使用手册 PDF 等 16 个

##### 3b. 真 SPA — 不可达（1个）

| # | 域名 | 原因 | 替代方案 |
|---|---|---|---|
| 26 | data.stats.gov.cn | JS bundle 404，API 403，Playwright 也失败（代理 502 / 直连 ERR_CONNECTION_RESET）。根因：该站 TLS 仅兼容 Windows Schannel，Chromium BoringSSL 无法握手 | 优先用 `stats.gov.cn` 静态数据页面；或 PowerShell Invoke-WebRequest（可达但无法执行 JS） |

##### 3c. 非 SPA — 已修正（2个）

| # | 域名 | 实际情况 | 正确 URL |
|---|---|---|---|
| 28 | xzfg.moj.gov.cn | 首页仅一行 `<script>window.location.href="./search2.html"</script>` | `https://xzfg.moj.gov.cn/search2.html` ✅ 200 (50KB) |
| 30 | www.mof.gov.cn | 首页重定向到 `/index.htm`（PC）或 `m.mof.gov.cn`（移动端） | `https://www.mof.gov.cn/index.htm` ✅ 200 (107KB) |

#### 模式4：特殊结构（6个）

| # | 域名 | 内容获取路径 | 历史内容路径 | 摸索过程 |
|---|---|---|---|---|
| 31 | www.gov.cn | `/yaowen/liebiao/` 要闻列表、`/zhengce/content/` 政策内容 | `/lianbo/{YYYYMM}/` 联播、`/yaowen/{YYYYMM}/` 要闻按月 | 首页含"要闻""政策""联播"三大内容区，要闻列表页含分页，政策内容页为独立路径 |
| 32 | www.81.cn | `/xw/` 新闻、`/js/` 军事 | `/xw/{YYYYMM}/`、`/js/{YYYYMM}/` | 军事新闻门户，首页含"新闻""军事"栏目入口 |
| 33 | www.ccdi.gov.cn | `/toutiao/` 头条、`/special/` 专题 | `/toutiao/{YYYYMM}/` | 纪检监察网站，会议资料和公报以专题页形式集中发布 |
| 34 | www.chsi.com.cn | `/xw/` 新闻、`/zx/` 资讯 | `/xw/{YYYYMM}/`、`/zx/{YYYYMM}/` | 学信网，首页含新闻资讯入口，核心查询功能需验证码 |
| 35 | www.neea.edu.cn | `/xw/` 新闻、`/ks/` 考试 | `/html1/category/` 分类目录 | 教育考试网，分类目录为数字 ID 格式 |
| 36 | jsj.moe.gov.cn | `/xw/` 新闻 | `/n1/` 国内新闻、`/n2/` 国外动态 | 涉外监管信息网，中外合作办学名单为静态页面 |

#### ⛔ 不可达网站（9个）

| # | 域名 | 不可达原因 | 备注 |
|---|---|---|---|
| 37 | www.npc.gov.cn | TLS 握手失败 | 中国人大网，立法/会议核心源 |
| 38 | www.scio.gov.cn | 证书信任链断裂 | 国新办，新闻发布会集中出口 |
| 39 | www.ncha.gov.cn | 连接被远程关闭 | 国家文物局 |
| 40 | www.csc.edu.cn | 412 Precondition Failed | 国家留学网 |
| 41 | 国家规章库 | 404（`gov.cn/zhengce/xxgk/guizhang/` 路径已失效） | 无独立域名，挂载在 www.gov.cn 下 |
| 42 | www.mod.gov.cn | Schannel SSL 失败 | 国防部官网 |
| 43 | www.cppcc.gov.cn | Schannel SSL 失败 | 中国政协网 |
| 44 | www.jiangxi.gov.cn | 连接超时 | 江西省人民政府 |
| 45 | www.zxyc.gov.cn | Schannel SSL 失败 | 宜春市政协 |

---

# 附录：探索过程记录

> 以下记录开发过程中各临时脚本的核心逻辑与结论，供后续维护参考。
> 最终可运行脚本已整合为 `gov_monitor.py`（单文件）。

## A. 访问性检查 (check_accessibility.py)

**用途**：批量检查 45 个 URL 的 HTTP 可达性。

**核心逻辑**：
- 使用 `urllib.request` + 宽松 SSL 上下文（`check_hostname=False, verify_mode=CERT_NONE`）
- 兼容旧版 TLS（`OP_LEGACY_SERVER_CONNECT`）
- 输出格式：状态码 + 延迟条形图 + 错误详情

**关键发现**：
- 初始 23 URL → 19 可达 / 4 失败
- 追加会议发布 URL 后 → 45 URL → 36 可达 / 9 不可达
- 9 个不可达根因：SSL 证书问题（5个）、HTTP 错误（3个）、连接拒绝（1个）

## B. SPA 网站 API 逆向 (api_reverse.py, extract_api.py, debug_search.py)

**用途**：对 flk.npc.gov.cn 和 zwfw.moe.gov.cn 进行 API 端点逆向。

**方法**：
1. 下载 JS bundle（`static/js/app.*.js`）→ `extract_api.py` 正则提取 API URL
2. 对提取的端点逐一测试 GET/POST

**flk.npc.gov.cn 结论**：
- `GET /api/aggregateData` → ✅ 返回统计数据（宪法1/法律302/行政法规605条）
- `POST /api/search/list` → ❌ 所有参数组合返回 `{"code":500,"msg":"系统异常"}`
- `GET /api/captchaImage` → ✅ 返回验证码图片（base64）
- `GET /api/enumData` → ✅ 返回字典数据
- `GET /api/wjConfig` → ✅ 返回配置
- **根因**：搜索接口强制校验验证码，需人工识别后传入 `captchaCode` + `captchaId`
- **12 组参数组合测试**（debug_search3.py）：空对象、keyword only、+pagination、+searchType、+lawType、+status、+office、+publishDate、+sortField、+captcha、empty keyword、no keyword → 全部返回 code:500

**zwfw.moe.gov.cn 结论**：
- `GET /dynamicList` → ✅ 返回 HTML 而非 JSON（SSR 渲染）
- `GET /home_search?keyword=` → ✅ 返回搜索结果
- `GET /dynamicDetail?id=` → ✅ 返回详情
- `GET /ServiceInformation` → ✅ 返回服务信息
- `GET /qualificaquery` → ✅ 返回资质查询

## C. SPA Playwright 抓取 (crawl_spa.py)

**用途**：使用 Playwright + Edge 浏览器渲染 SPA 页面。

**核心逻辑**：
- `sync_playwright().chromium.launch(channel="msedge", headless=True, proxy=PROXY)`
- 等待关键选择器（`.el-container` / `#app`）后提取链接和文本
- 保存完整渲染 HTML 到 `spa_rendered/`

**关键发现**：
- flk.npc.gov.cn: ✅ Playwright 可渲染，提取到导航链接
- zwfw.moe.gov.cn: ✅ Playwright 可渲染
- data.stats.gov.cn: ❌ Chromium BoringSSL 不兼容，需 Windows Schannel

## D. 静态页面路径探测 (test_static_pages.py)

**用途**：探测 flk.npc.gov.cn 是否存在静态 HTML 页面（非 SPA 路由）。

**测试 URL**：`/fl.html`, `/index.html`, `/search.html`, `/law.html`, `/list.html`, `/detail.html`

**结论**：全部返回相同 SPA 壳（`<div id="app"></div>`），无独立静态页面。

## E. 非搜索接口测试 (test_other_apis.py)

**用途**：测试 flk.npc.gov.cn 和 zwfw.moe.gov.cn 的非搜索 API 端点。

**flk 测试端点**：
- `recommend` → ❌ 500
- `prompts/search` → ❌ "Request method 'GET' not supported"（需 POST）
- `flfgDetails` → ❌ 500（需有效 id）
- `xgzl` → ❌ 500
- `xgwjDetails` → ❌ 500
- `fljc` → ❌ 500
- `hitDisplay` → ❌ 500

**结论**：除 aggregateData/enumData/wjConfig/captchaImage 外，其余接口均需有效鉴权或特定参数。

## F. 导航结构分析 (analyze_nav.py)

**用途**：解析 23 个网站首页 HTML，提取导航栏目与内容路径。

**核心逻辑**：
- `HTMLParser` 子类提取所有 `<a>` 标签
- 按关键词分类（新闻/政策/数据/通知/政务/服务/互动/机构/专题/媒体/会议/财政/规划/招聘）
- 识别历史存档链接（"往期"/"历史"/"回顾"/"归档"/"更多"/"全部"）
- 提取路径前缀模式（top 10）

**产出**：`nav_analysis/` 目录下每个站点一个 JSON，含分类链接、存档链接、路径前缀。

## G. PowerShell 脚本记录

| 脚本 | 用途 | 结论 |
|------|------|------|
| `fetch_homepages.ps1` | 批量下载 23 个首页 HTML | 成功，产出 `homepages/` |
| `fetch_spa_source.ps1` | 下载 SPA 网站 HTML 壳 | 成功，产出 `spa_source/` |
| `fetch_spa_js.ps1` | 下载 SPA 网站 JS bundle | 成功，用于 API 逆向 |
| `fetch_data_stats_js.ps1` | 下载 data.stats.gov.cn JS | 404 — JS 文件不存在 |
| `fetch_data_stats_js2.ps1` | 尝试其他 JS 路径 | 404 — 同上 |
| `fetch_data_stats_js3.ps1` | 尝试 API 路径 | 403 — 需认证 |
| `test_schannel.ps1` | 测试 PowerShell Schannel SSL | 修复 3 个深圳系网站 |
| `test_redirect.ps1` | 测试重定向行为 | 确认 xzfg.moj/mof 非 SPA |

## H. 最终架构决策

1. **单文件整合**：所有类合并到 `gov_monitor.py`，消除跨文件导入依赖
2. **CMS 配置化**：24 个标准 CMS 站点从每人 80 行代码降为 8 行配置
3. **Playwright 内置**：基类提供 `_fetch_playwright()`，子类设 `config.use_playwright=True` 即可
4. **编码自动检测**：meta charset → 候选列表 → 回退，解决财政部等 GBK 页面
5. **JSONL 增量输出**：天然支持断点续抓，进程崩溃不丢数据
6. **9 个不可达站点**：服务端问题，非代码能解决，框架已预留扩展位
