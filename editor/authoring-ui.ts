/** Motion is decorative: state and focus always change synchronously. */
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const disclosureStates = new WeakMap<HTMLDetailsElement, (open: boolean) => void>();
export function setExpanded(details: HTMLDetailsElement, open: boolean) { const apply = disclosureStates.get(details); if (apply) apply(open); else details.open = open; }
const easing = 'cubic-bezier(.2,.7,.2,1)';
export function enter(element: HTMLElement, duration = 180) {
  if (reducedMotion()) return;
  element.getAnimations().forEach(animation => animation.cancel());
  const base = getComputedStyle(element).transform;
  element.animate([{ opacity: .3, transform: `${base === 'none' ? '' : base} translateY(5px)` }, { opacity: 1, transform: base === 'none' ? 'translateY(0)' : base }], { duration, easing });
}
export function positions(elements: Iterable<HTMLElement>) {
  return new Map([...elements].map(element => [element, element.getBoundingClientRect().top]));
}
export function settle(before: Map<HTMLElement, number>) {
  if (reducedMotion()) return;
  for (const [element, top] of before) {
    if (!element.isConnected) continue;
    const offset = top - element.getBoundingClientRect().top;
    if (Math.abs(offset) > 1) element.animate([{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' }], { duration: 200, easing });
  }
}
export function disclosure(details: HTMLDetailsElement, changed?: (open: boolean) => void) {
  const summary = details.querySelector<HTMLElement>(':scope > summary');
  if (!summary) return;
  let animation: Animation | undefined;
  let target = details.open;
  disclosureStates.set(details, open => { animation?.cancel(); animation = undefined; target = open; details.open = open; details.style.removeProperty('overflow'); summary.setAttribute('aria-expanded', String(open)); });
  summary.setAttribute('aria-expanded', String(details.open));
  summary.addEventListener('click', event => {
    if ((event.target as HTMLElement).closest('button,input,select,a')) return;
    event.preventDefault();
    summary.focus({ preventScroll: true });
    const start = details.getBoundingClientRect().height;
    const nextTarget = animation ? !target : !details.open;
    animation?.cancel();
    target = nextTarget;
    summary.setAttribute('aria-expanded', String(target));
    changed?.(target);
    if (reducedMotion()) { details.open = target; details.style.removeProperty('overflow'); return; }
    details.open = true;
    const style = getComputedStyle(details);
    const collapsed = summary.getBoundingClientRect().height + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    const end = target ? details.getBoundingClientRect().height : collapsed;
    details.style.overflow = 'hidden';
    const next = details.animate([{ height: `${start}px` }, { height: `${end}px` }], { duration: 200, easing });
    animation = next;
    void next.finished.then(() => {
      if (animation !== next) return;
      details.open = target;
      details.style.removeProperty('overflow');
      animation = undefined;
    }).catch(() => undefined);
  });
}
export function closeMenus(root: HTMLElement) {
  root.querySelectorAll<HTMLDetailsElement>('details.hb-menu[open]').forEach(menu => menu.open = false);
}
export interface EditorActions {
  beforeChange: () => void;
  deleted: (message: string, undo: () => void) => void;
}
