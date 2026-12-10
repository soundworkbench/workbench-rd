import { SCOPED_WORKBENCH_CSS } from './scopedCss.generated';
import { SCOPED_PLUGIN_OVERRIDES_CSS } from './pluginOverrides';

const STYLE_ELEMENT_ID = 'swb-rd-workbench-styles';

export function injectWorkbenchStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  const combined = `${SCOPED_WORKBENCH_CSS}\n${SCOPED_PLUGIN_OVERRIDES_CSS}`;
  const existing = document.getElementById(STYLE_ELEMENT_ID);
  if (existing) {
    if (existing.textContent !== combined) {
      existing.textContent = combined;
    }
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = combined;
  document.head.appendChild(style);
}
