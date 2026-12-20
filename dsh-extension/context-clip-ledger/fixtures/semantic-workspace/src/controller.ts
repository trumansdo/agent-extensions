import { clipItems, type ClipService } from "./core";
export function runClip(service: ClipService): string[] {
  return clipItems("demo", service.limit);
}
