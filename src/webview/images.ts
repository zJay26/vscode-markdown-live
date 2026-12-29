import type { Settings } from '../shared/protocol';
import { send } from './bridge';
import { t } from './i18n';

const isRemote = /^https?:/i;
const isHttps = /^https:\/\//i;

// Keep references only while a resolution is pending. A later policy change
// must also invalidate outstanding requests, even if the URL stays the same.
export class ImageResources {
  private waiting = new Map<string, Set<HTMLImageElement>>();
  private cache = new Map<string, string>();
  private queued = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  private policy: Settings['remoteImages'] = 'https';

  configure(policy: Settings['remoteImages'], root?: HTMLElement) {
    policy ??= 'https';
    if (this.policy === policy) return;
    this.policy = policy;
    this.cache.clear();
    for (const key of this.waiting.keys()) {
      if (isRemote.test(key)) { this.waiting.delete(key); this.queued.delete(key); }
    }
    root?.querySelectorAll<HTMLImageElement>('img[data-resource]').forEach(img => {
      const path = img.dataset.resource!;
      if (isRemote.test(path)) this.resolve(path, img);
    });
  }

  resolve(path: string, image: HTMLImageElement) {
    image.dataset.resource = path;
    image.parentElement?.querySelector('.load-remote')?.remove();
    image.removeAttribute('src');
    if (/^data:image\//i.test(path)) { image.src = path; return; }
    if (isRemote.test(path)) {
      if (!isHttps.test(path) || this.policy === 'never') return;
      if (this.policy === 'ask') {
        let host: string;
        try { host = new URL(path).host; } catch { return; }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'load-remote';
        button.textContent = t('加载图片') + ' · ' + host;
        button.title = path;
        button.onmousedown = event => event.preventDefault();
        button.onclick = event => {
          event.stopPropagation();
          if (this.policy !== 'ask') return;
          button.remove();
          this.request(path, image);
        };
        image.after(button);
        return;
      }
    }
    this.request(path, image);
  }

  private request(path: string, image: HTMLImageElement) {
    if (!path || path.length > 32768) return;
    if (this.cache.has(path)) {
      const url = this.cache.get(path);
      if (url) image.src = url;
      return;
    }
    let pending = this.waiting.get(path);
    if (!pending) {
      this.waiting.set(path, pending = new Set());
      this.queued.add(path);
    }
    pending.add(image);
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const paths = Array.from(this.queued);
      this.queued.clear();
      for (let i = 0; i < paths.length; i += 1000) {
        send({ type: 'resolveImages', paths: paths.slice(i, i + 1000), ...(this.policy === 'ask' ? { approved: true } : {}) });
      }
    }, 20);
  }

  receive(urls: Record<string, string>) {
    for (const [path, url] of Object.entries(urls)) {
      const pending = this.waiting.get(path);
      if (!pending) continue;
      this.waiting.delete(path);
      if (isRemote.test(path) && (this.policy === 'never' || !isHttps.test(url))) continue;
      if (this.cache.size >= 2048) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(path, url);
      if (url) for (const image of pending) if (image.dataset.resource === path) image.src = url;
    }
  }
}
