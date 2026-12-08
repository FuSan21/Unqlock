import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Stored } from '@/lib/api';
import * as Panels from '@/lib/panel-settings';
import { Segmented, Toggle } from '../components/controls';
import { Unavailable } from '../components/Unavailable';
import { ActionRow, Button, Card, Note, Page, Status } from '../components/layout';
import { usePageOpen, usePages } from '../pages';
import { getTargetTab, type TargetTab } from '../runtime';

type PanelId = Panels.PanelId;
const visibilityOptions = [['native', 'Default'], ['start', 'Start collapsed'], ['always', 'Always collapsed']] as const;
const sizingOptions = [['native', 'Default'], ['custom', 'Custom'], ['remember', 'Remember last']] as const;
const tabsOptions = [['native', 'Default'], ['wrapped', 'Multi-line'], ['hidden', 'Hidden']] as const;
const promotionsOptions = [['native', 'Default'], ['icon', 'Icon'], ['env', 'Environment']] as const;
const restoresOptions = [['native', 'Default'], ['hover', 'On hover'], ['always', 'Always']] as const;
const collapseReason = 'Choose Default or Multi-line to collapse the tab bar.';
const lockedReason = 'Choose another visibility option to change this panel’s size.';
const builderUrl = /^https:\/\/[^/]+\/ide\/builder\/workspaces\/[^/]+\/modules\//;

interface WidthProps { id: PanelId; label: string; value: number | null; reason: string; onCommit: (width: number) => void; onInvalid: () => void }

// The default width. It saves when the value is committed, on blur or Enter, rather than on every
// keystroke, and shows the saved value whenever it is not being edited.
function WidthField({ id, label, value, reason, onCommit, onInvalid }: WidthProps) {
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef({ onCommit, onInvalid, value });
  latest.current = { onCommit, onInvalid, value };
  // Show a newly saved width, unless the field is being edited.
  useEffect(() => {
    const element = input.current!;
    if (document.activeElement === element) return;
    element.value = value === null ? '' : String(value);
    element.removeAttribute('aria-invalid');
  }, [value]);
  // A ref callback follows the element if the field is remounted, such as when it is first disabled.
  const attach = useCallback((element: HTMLInputElement | null) => {
    input.current = element;
    if (!element) return;
    if (document.activeElement !== element) element.value = latest.current.value === null ? '' : String(latest.current.value);
    const listener = () => {
      if (!element.checkValidity() || Panels.width(element.valueAsNumber) === null) {
        element.setAttribute('aria-invalid', 'true');
        latest.current.onInvalid();
        return;
      }
      element.removeAttribute('aria-invalid');
      latest.current.onCommit(element.valueAsNumber);
    };
    element.addEventListener('change', listener);
    return () => element.removeEventListener('change', listener);
  }, []);
  return (
    <>
      <label htmlFor={id + '-width'}>Default width (px)</label>
      <Unavailable reason={reason} label={label + ' default width (px)'}>
        <input ref={attach} id={id + '-width'} type="number" min="120" max="1600" step="1" placeholder="120–1600" aria-label={label + ' default width (px)'} disabled={Boolean(reason)} />
      </Unavailable>
    </>
  );
}

export function BuilderPanels() {
  const { current } = usePages();
  const [config, setConfig] = useState(() => Panels.settings());
  const [tabs, setTabs] = useState<Panels.TabsMode>('native');
  const [collapsed, setCollapsed] = useState(false);
  const [promotions, setPromotions] = useState<Panels.PromotionsMode>('icon');
  const [restores, setRestores] = useState<Panels.RestoresMode>('hover');
  const [widths, setWidths] = useState<Partial<Record<PanelId, number | null>>>({});
  const [sizingErrors, setSizingErrors] = useState<Partial<Record<PanelId, string>>>({});
  const [remembered, setRemembered] = useState<Stored>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const target = useRef<TargetTab | null>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const pendingSaves = useRef(0);
  const refreshing = useRef(false);

  // Measures the open panels in the active module. Only a builder module that is still the page this
  // visit started on is measured; anything else has no widths.
  async function measure() {
    let measured: { widths?: Partial<Record<PanelId, number | null>>; errors?: Partial<Record<PanelId, string>> } = {};
    try {
      const active = await getTargetTab();
      if (active?.id && builderUrl.test(active.url || '') && (!target.current || (target.current.id === active.id && target.current.url === active.url))) {
        target.current = { id:active.id, url:active.url };
        measured = await api.tabs.sendMessage(active.id, { type:'panels.measure' }) || {};
      }
    } finally {
      setWidths(measured.widths || {});
      setSizingErrors(measured.errors || {});
    }
    return measured.widths || {};
  }

  async function persist(id: PanelId | null, patch: Partial<Panels.PanelPreference> | null, reset: boolean) {
    const latest = Panels.settings((await api.storage.local.get('builderPanels')).builderPanels);
    const next = id ? { ...latest, [id]:{ ...latest[id], ...patch } } : Panels.settings();
    const update: Record<string, unknown> = { builderPanels:next };
    const cleared = id ? [id] : Panels.panelIds;
    if (reset) for (const key of cleared) update[Panels.rememberedKey(key)] = null;
    // Reset all builder panels brings the tab bar and History's defaults back too.
    if (!id) Object.assign(update, { [Panels.tabsKey]:'native', [Panels.tabsCollapsedKey]:false, [Panels.promotionsKey]:'icon', [Panels.restoresKey]:'hover' });
    await api.storage.local.set(update);
    if (reset) setRemembered((previous: Stored) => ({ ...previous, ...Object.fromEntries(cleared.map(key => [Panels.rememberedKey(key), null])) }));
    if (pendingSaves.current === 1) {
      setConfig(next);
      if (!id) { setTabs('native'); setCollapsed(false); setPromotions('icon'); setRestores('hover'); }
      setStatus('Saved. Start collapsed applies on the next module visit. Widths fit the available space.');
    }
  }

  // Keep keyboard focus and serialize every change, including reset requests.
  function enqueue(write: () => Promise<void>) {
    pendingSaves.current++;
    setBusy(true);
    setStatus('Saving…');
    saveQueue.current = saveQueue.current.then(async () => {
      try { await write(); }
      catch { setStatus('Could not save. Try again.'); }
      finally {
        pendingSaves.current--;
        setBusy(pendingSaves.current > 0);
      }
    });
    return saveQueue.current;
  }

  function save(id: PanelId | null, patch: Partial<Panels.PanelPreference> | null, reset = false) {
    setConfig(previous => id ? { ...previous, [id]:{ ...previous[id], ...patch } } : Panels.settings());
    if (!id) { setTabs('native'); setCollapsed(false); setPromotions('icon'); setRestores('hover'); }
    return enqueue(() => persist(id, patch, reset));
  }

  // The tab bar's and History's preferences save on their own, outside the panel settings.
  function saveSetting(key: string, value: unknown, message: string) {
    return enqueue(async () => {
      await api.storage.local.set({ [key]:value });
      if (pendingSaves.current === 1) setStatus(message);
    });
  }

  function saveTabs(mode: Panels.TabsMode) {
    setTabs(mode);
    return saveSetting(Panels.tabsKey, mode, mode === 'hidden' ? 'Saved. Open builder pages keep only their current tab.' : mode === 'wrapped' ? 'Saved. Tabs show their full names.' : 'Saved. New tabs open as usual.');
  }

  function saveCollapsed(value: boolean) {
    setCollapsed(value);
    return saveSetting(Panels.tabsCollapsedKey, value, value ? 'Saved. The tab bar shows while you hover the header.' : 'Saved. The tab bar stays open.');
  }

  function savePromotions(mode: Panels.PromotionsMode) {
    setPromotions(mode);
    return saveSetting(Panels.promotionsKey, mode, mode === 'native' ? 'Saved. History shows saves as Unqork does.' : mode === 'env' ? 'Saved. History names the environments promoted saves went to.' : 'Saved. History marks promoted saves.');
  }

  function saveRestores(mode: Panels.RestoresMode) {
    setRestores(mode);
    return saveSetting(Panels.restoresKey, mode, mode === 'native' ? 'Saved. History shows restored saves as Unqork does.' : mode === 'always' ? 'Saved. History draws a guide from each restored save to its source.' : 'Saved. Hover a restored save’s badge to see its source.');
  }

  usePageOpen('panels-page', async () => {
    setLoading(true);
    setStatus('Loading panel settings…');
    target.current = null;
    try {
      const result = await api.storage.local.get(['builderPanels', Panels.tabsKey, Panels.tabsCollapsedKey, Panels.promotionsKey, Panels.restoresKey, ...Panels.panelIds.map(Panels.rememberedKey)]);
      setConfig(Panels.settings(result.builderPanels));
      setTabs(Panels.tabsMode(result[Panels.tabsKey]));
      setCollapsed(Panels.tabsCollapsed(result[Panels.tabsCollapsedKey]));
      setPromotions(Panels.promotionsMode(result[Panels.promotionsKey]));
      setRestores(Panels.restoresMode(result[Panels.restoresKey]));
      setRemembered(result);
      try { await measure(); } catch { setWidths({}); }
      setLoading(false);
      setStatus('');
    } catch { setStatus('Could not load panel settings. Reopen Unqlock to retry.'); }
  });

  // The floating settings can stay open while panels change behind it.
  const refresh = useRef<() => void>(() => {});
  refresh.current = async () => {
    if (refreshing.current || pendingSaves.current > 0 || current !== 'panels-page' || loading) return;
    refreshing.current = true;
    try { await measure(); } catch { /* A closed or navigating module will be measured again on the next refresh. */ }
    finally { refreshing.current = false; }
  };
  useEffect(() => {
    const tick = () => refresh.current();
    const timer = setInterval(tick, 1000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); };
  }, []);

  return (
    <Page id="panels-page" access="note">
      <form id="panels-form" aria-busy={busy} onSubmit={event => event.preventDefault()}>
        <fieldset id="panels-fields" disabled={loading}>
          <Card title="Navigation tabs">
            <Segmented name="navigation-tabs" legend="Tab bar" label="Navigation tabs" optionHelp={{ wrapped:'Shows each tab’s full name over as many lines as it needs.', hidden:'Removes the bar and closes other tabs.' }} options={tabsOptions} value={tabs}
              onChange={saveTabs} />
            <Toggle name="navigation-tabs-collapsed" label="Collapse until header hover" checked={collapsed} reason={tabs === 'hidden' ? collapseReason : ''}
              help="Shows the bar while you hover the header." onChange={saveCollapsed} />
          </Card>
          <Card title="History">
            <Segmented name="history-promotions" legend="Promotion badges" label="Promotion badges" help="Marks promoted saves in History. Hover one to see where, by whom and when."
              optionHelp={{ icon:'A rocket on each promoted save.', env:'The environments each save was promoted to.' }} options={promotionsOptions} value={promotions}
              onChange={savePromotions} />
            <Segmented name="history-restores" legend="Restored saves" label="Restored saves" help="Marks restored saves with the save each came from."
              optionHelp={{ hover:'Draws a guide to the source while you hover a badge.', always:'Draws every guide.' }} options={restoresOptions} value={restores}
              onChange={saveRestores} />
          </Card>
          {Panels.panelIds.map(id => {
            const meta = Panels.panels[id];
            const pref = config[id];
            const locked = pref.visibility === 'always' ? lockedReason : '';
            const width = widths[id];
            const rememberedWidth = remembered[Panels.rememberedKey(id)];
            let note = pref.sizing === 'remember'
              ? (rememberedWidth ? 'Last saved: ' + rememberedWidth + ' px.' : 'Drag the panel’s handle to save its width.')
              : '';
            if (pref.sizing !== 'native' && sizingErrors[id]) note = sizingErrors[id]!;
            return (
              <Card key={id} title={meta.label}>
                <Segmented name={id + '-visibility'} legend="Visibility" label={meta.label + ' visibility'} options={visibilityOptions} value={pref.visibility}
                  optionHelp={{ start:'Collapsed each time you open a module or reload.', always:'Collapsed and kept from reopening.' }}
                  onChange={visibility => save(id, { visibility })} />
                <Segmented name={id + '-sizing'} legend="Width" label={meta.label + ' width'} options={sizingOptions} value={pref.sizing} reason={locked}
                  optionHelp={{ custom:'Applied when a module opens.', remember:'Keeps the width you last dragged to.' }}
                  onChange={sizing => save(id, {
                    sizing,
                    ...(sizing === 'custom' && configRef.current[id].width === null ? { width:Panels.width(widths[id]) || 300 } : {})
                  })} />
                <WidthField id={id} label={meta.label} value={pref.width} reason={locked || (pref.sizing !== 'custom' ? 'Choose a Custom width to enter one.' : '')}
                  onCommit={value => save(id, { width:value })}
                  onInvalid={() => setStatus('Enter a whole-number width from 120 to 1600 pixels. The saved width has not changed.')} />
                {note && <Note>{note}</Note>}
                <ActionRow>
                  <Button aria-label={'Use current ' + meta.label + ' width'} reason={locked || (!width ? 'Open this panel in the active module to use its current width.' : '')}
                    onClick={async () => {
                      try {
                        const measured = await measure();
                        if (Panels.width(measured[id]) === null) throw new Error();
                        await save(id, { width:measured[id]!, sizing:'custom' });
                      } catch { setStatus('Open this panel in the active module, then try again.'); }
                    }}>Use current width</Button>
                  <Button aria-label={'Reset ' + meta.label} onClick={() => save(id, Panels.settings()[id], true)}>Reset</Button>
                </ActionRow>
              </Card>
            );
          })}
        </fieldset>
        <button id="panels-reset" type="button" disabled={loading} onClick={() => save(null, null, true)}>Reset all builder panels</button>
      </form>
      <Status id="panels-status">{status}</Status>
    </Page>
  );
}
