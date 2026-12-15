export const OBJECT_LINK_EVENT = 'bsub:open-object-link';

/** 发射对象链接打开事件：各宿主（主窗口/随身窗口）各自监听并路由。 */
export function openObjectLink(uri: string): void {
  window.dispatchEvent(new CustomEvent(OBJECT_LINK_EVENT, { detail: String(uri || '') }));
}
