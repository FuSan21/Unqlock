import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import * as DevOverlay from '@/lib/dev-overlay';
import { send as sendMessage, type Message } from '@/lib/messages';
import * as SseDebugger from '@/lib/sse-debugger';
import { clearRuns } from '@/lib/sse-history';
import { Segmented, Select, TextArea, TextField, Toggle } from '../components/controls';
import { Tabs } from '../components/Tabs';
import { needs, unqork } from '@/lib/access';
import { ActionRow, Button, Confirmation, Note, Page, SettingsHeading, Status } from '../components/layout';
import { useAccess } from '../access';
import { useDebug, type FeedbackId, type ValueType } from '../debug';
import { usePageLeave, usePageOpen } from '../pages';
import { useStorageChange } from '../storage';

type TabId = 'inspect' | 'data' | 'execute';

function Feedback({ id }: { id: FeedbackId }) {
  const { feedback } = useDebug();
  return <Status className="debug-feedback" state={feedback[id].state}>{feedback[id].text}</Status>;
}

// A button that runs one quick action on the page.
function ActionButton({ action, feedback, primary, children }: { action: 'log' | 'set' | 'remove' | 'trigger'; feedback: FeedbackId; primary?: boolean; children: string }) {
  const debug = useDebug();
  const access = useAccess();
  // Access comes first: without it, nothing here can run, and the button asks for it.
  const reason = debug.accessReason || (action === 'log' ? '' : debug.productionReason);
  return (
    <Button className={primary ? 'debug-primary' : undefined} data-quick-action={action} reason={reason}
      activate={debug.accessReason ? () => { access.request('page'); } : undefined}
      onClick={event => debug.run(action, event.currentTarget, feedback)}>{children}</Button>
  );
}

// The two options for Unqork's own dev overlay, the drawer holding the SSE Debugger: Detach dev overlay and
// the Unqlock SSE debugger. Browser preferences rather than page actions. Both run on Unqork sites, which the
// manifest holds; the background registers their scripts only while one is on and the browser grants that access.
const overlayOptions = {
  detach:{
    key:DevOverlay.key, name:'dev-overlay-detach', id:'dev-overlay', label:'Detach dev overlay',
    help:'Opens Unqork’s debugger in its own window.',
    on:'On. The Detach button is in the dev overlay.'
  },
  debugger:{
    key:SseDebugger.key, name:'sse-debugger', id:'sse-debugger', label:'Unqlock SSE debugger',
    help:'Runs a module and shows each step.',
    on:'On. The debugger button is in the dev overlay.'
  }
} as const;

// Plain preferences under the Unqlock SSE debugger, which already holds the access they need: hide Unqork's
// dev overlay and open Unqlock's debugger from Server-Side Execute instead, and keep past runs.
function DebuggerPreference({ storageKey, name, label, help, onOff }: { storageKey: string; name: string; label: string; help: string; onOff?: () => void }) {
  const [on, setOn] = useState(false);
  const load = () => { api.storage.local.get(storageKey).then(stored => setOn(SseDebugger.enabled(stored[storageKey])), () => {}); };
  usePageOpen('quick-page', load);
  useEffect(load, []);
  useStorageChange([storageKey], changes => setOn(SseDebugger.enabled(changes[storageKey].newValue)));
  const change = (value: boolean) => {
    setOn(value);
    // Only once the option is saved off, so a failed save leaves what it kept in place.
    api.storage.local.set({ [storageKey]:value }).then(() => { if (!value) onOff?.(); }, () => setOn(!value));
  };
  return (
    <Toggle name={name} label={label} help={help} checked={on} onChange={change} />
  );
}

function OverlayOption({ option }: { option: keyof typeof overlayOptions }) {
  const settings = overlayOptions[option];
  const access = useAccess();
  const [on, setOn] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  // The background answers for the option and its access, since a floating menu frame may have no
  // permissions API to check access with.
  const send = async (message: Message<'devOverlay.state'> | Message<'devOverlay.set'>) => {
    const result: { on: boolean; needsAccess?: boolean } = await sendMessage(option === 'detach' ? message : { ...message, option }, 'Could not reach Unqlock. Reopen the menu and try again.');
    setOn(result.on === true);
    return result;
  };
  const load = () => { send({ type:'devOverlay.state' }).catch(() => setOn(false)); };
  usePageOpen('quick-page', load);
  // Unqork sites coming back, or going, changes whether the option runs.
  useEffect(load, [access.state.unqork]);
  // The prompt window saves the option once access is granted there.
  useStorageChange([settings.key], changes => {
    load();
    if (changes[settings.key].newValue === true) setStatus(settings.on);
  });
  // While the browser withholds Unqork sites, the switch asks for it, and turns the option on once allowed.
  async function allow() {
    setStatus('');
    const outcome = await access.request('unqork', option);
    if (outcome === 'granted') { await send({ type:'devOverlay.set', on:true }).catch(() => {}); setStatus(settings.on); }
    else setStatus(outcome === 'window' ? 'Allow access in the Unqlock window.' : 'Access was not allowed, so it stays off.');
  }
  async function change(value: boolean) {
    setPending(true);
    try {
      const result = await send({ type:'devOverlay.set', on:value });
      setStatus(result.needsAccess ? 'Unqlock has no access to Unqork sites, so it stays off.' : value ? settings.on : 'Off.');
    } catch (error) { setStatus('Couldn’t save: ' + (error as Error).message); }
    finally { setPending(false); }
  }
  return (
    <>
      <Toggle name={settings.name} label={settings.label} help={settings.help} checked={on} disabled={pending || access.pending} onChange={change}
        reason={access.state.unqork ? '' : needs(unqork)} activate={allow} />
      <Status id={settings.id + '-status'}>{status}</Status>
      {option === 'debugger' && on && <>
        <DebuggerPreference storageKey={SseDebugger.replaceKey} name="sse-debugger-replace" label="Use instead of Unqork’s debugger" help="Server-Side Execute opens Unqlock’s debugger. Also hides Unqork’s Shortcuts manager." />
        {/* The debugger window shares this page's origin, so its saved runs are deleted from here. */}
        <DebuggerPreference storageKey={SseDebugger.keepRunsKey} name="sse-debugger-keep-runs" label="Keep past runs" help="Stores the last 10 runs, submission data included, in this browser for 30 days." onOff={() => clearRuns(localStorage)} />
      </>}
    </>
  );
}

function DevOverlayOptions() {
  return (
    <>
      <SettingsHeading>Unqork dev overlay</SettingsHeading>
      <OverlayOption option="detach" />
      <OverlayOption option="debugger" />
    </>
  );
}

export function DebugTools() {
  const debug = useDebug();
  const { form, setForm, productionReason } = debug;
  const [tab, setTab] = useState<TabId>('inspect');
  usePageOpen('quick-page', () => { debug.checkPage(); });
  usePageLeave('quick-page', ({ escape }) => {
    if (escape && debug.pending) {
      debug.cancel(true);
      return false;
    }
    debug.cancel();
  });
  const tabs = [
    { id:'inspect' as const, label:'Inspect', panel:(
      <>
        <Note>Log submission and cache data to the page’s DevTools Console. Output may contain sensitive information.</Note>
        <Select id="log-style" label="Console output" options={[['grouped', 'Grouped'], ['object', 'Single object']] as const} value={form.logStyle} onChange={logStyle => setForm({ logStyle })} />
        <ActionButton action="log" feedback="inspect" primary>Log page data</ActionButton>
        <Feedback id="inspect" />
      </>
    ) },
    { id:'data' as const, label:'Data', panel:(
      <>
        <Note>Edit in-memory submission data. Changes are not saved by Unqlock.</Note>
        <TextField id="property-key" label="Property name (exact key)" placeholder="customerId" value={form.propertyKey} reason={productionReason} onChange={event => setForm({ propertyKey:event.target.value })} />
        <Segmented<ValueType> className="value-types" name="value-type" legend="Value type" label="Value type" optionLabel={(_value, text) => text} options={[['text', 'Text'], ['number', 'Number'], ['object', 'JSON']]}
          value={form.valueType} reason={productionReason} onChange={valueType => setForm({ valueType })} />
        <TextArea id="property-value" label="Value" rows={3} spellCheck={false} placeholder="Enter a value" value={form.value} reason={productionReason} onChange={event => setForm({ value:event.target.value })} />
        <ActionRow>
          <ActionButton action="set" feedback="data" primary>Update property</ActionButton>
          <ActionButton action="remove" feedback="data">Remove property</ActionButton>
        </ActionRow>
        <Feedback id="data" />
      </>
    ) },
    { id:'execute' as const, label:'Execute', panel:(
      <>
        <Note>Run a component by its exact key. This may save data or call external integrations.</Note>
        <TextField id="component-key" label="Component key" placeholder="calculatePremium" value={form.componentKey} reason={productionReason} onChange={event => setForm({ componentKey:event.target.value })} />
        <ActionButton action="trigger" feedback="execute" primary>Run component</ActionButton>
        <Feedback id="execute" />
      </>
    ) }
  ];
  return (
    <Page id="quick-page" access="chip">
      <p className="debug-subtitle">Inspect data and test component behavior.</p>
      <fieldset id="quick-controls" disabled={debug.controlsDisabled}>
        <Tabs label="Debug tools" tabs={tabs} selected={tab} onSelect={id => { debug.cancel(); setTab(id); }} />
        <Confirmation id="debug-confirmation" open={Boolean(debug.pending)} production={debug.pending?.production} text={debug.pending?.text} textId="confirmation-text"
          confirm={{ id:'confirm-action', label:debug.pending?.confirm || 'Confirm', onClick:debug.confirm }} cancel={{ id:'cancel-action', onClick:() => debug.cancel(true) }} />
      </fieldset>
      <Status id="quick-status">{debug.status}</Status>
      <DevOverlayOptions />
    </Page>
  );
}
