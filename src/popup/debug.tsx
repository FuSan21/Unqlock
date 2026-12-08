import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { api } from '@/lib/api';
import { send } from '@/lib/messages';
import * as Environment from '@/lib/environment';
import { runQuickAction, type QuickRequest, type QuickResult } from '@/lib/quick-actions';
import { useAccess } from './access';
import { usePages } from './pages';
import { embedded, getTargetTab, type TargetTab } from './runtime';
import { useStorageChange } from './storage';

export type FeedbackId = 'inspect' | 'data' | 'execute' | 'home';
export interface Feedback { text: string; state?: 'pending' | 'success' | 'error' }
export type ValueType = 'text' | 'number' | 'object';
export interface DebugForm { logStyle: 'grouped' | 'object'; propertyKey: string; value: string; valueType: ValueType; componentKey: string }
interface Pending { request: QuickRequest; button: HTMLElement; feedback: FeedbackId; text: string; confirm: string; production: boolean }

interface Debug {
  form: DebugForm;
  setForm: (patch: Partial<DebugForm>) => void;
  // Set while the active tab is checked, or an action runs.
  controlsDisabled: boolean;
  busy: boolean;
  status: string;
  // Why Data and Execute are unavailable on this page.
  productionReason: string;
  // Why every action is unavailable: a floating menu on a page Unqlock has no access to. The toolbar popup acts
  // through the click that opened it (activeTab), so it never needs this.
  accessReason: string;
  feedback: Record<FeedbackId, Feedback>;
  pending: Pending | null;
  checkPage: () => Promise<void>;
  run: (action: QuickRequest['action'], button: HTMLElement, feedback: FeedbackId) => void;
  confirm: () => void;
  cancel: (focus?: boolean) => void;
  logFromHome: (button: HTMLElement) => Promise<void>;
}

const DebugContext = createContext<Debug | null>(null);

export function useDebug() {
  const debug = useContext(DebugContext);
  if (!debug) throw new Error('useDebug needs a DebugProvider');
  return debug;
}

const reserved = ['__proto__', 'constructor', 'prototype'];

export function DebugProvider({ children }: { children: ReactNode }) {
  const pages = usePages();
  const [form, setFormState] = useState<DebugForm>({ logStyle:'grouped', propertyKey:'', value:'', valueType:'text', componentKey:'' });
  const [controlsDisabled, setControlsDisabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const access = useAccess();
  const accessReason = embedded() ? access.reason : '';
  const [environment, setEnvironment] = useState<{ current: Environment.Detected; settings: Environment.EnvironmentSettings } | null>(null);
  const [feedback, setFeedback] = useState<Record<FeedbackId, Feedback>>({ inspect:{ text:'' }, data:{ text:'' }, execute:{ text:'' }, home:{ text:'' } });
  const [pending, setPending] = useState<Pending | null>(null);
  const target = useRef<TargetTab | undefined>(undefined);
  const busyRef = useRef(false);
  const formRef = useRef(form);
  formRef.current = form;
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const blocked = environment?.current.kind === 'production' && environment.settings.blockProduction;
  const productionReason = blocked ? 'Disabled by Environments → Disable Data and Execute in production.' : '';
  const say = (id: FeedbackId, text: string, state?: Feedback['state']) => setFeedback(previous => ({ ...previous, [id]:{ text, state } }));

  const describe = useCallback((value: { current: Environment.Detected; settings: Environment.EnvironmentSettings } | null) => {
    const production = value?.current.kind === 'production' && value.settings.blockProduction;
    setStatus((value?.current.label || 'UNKNOWN') + (production ? ' · Data and Execute tools are disabled in production.' : ' · For Angular Unqork application pages.'));
  }, []);

  const cancel = useCallback((focus = false) => {
    const button = pendingRef.current?.button;
    setPending(null);
    if (focus) button?.focus();
  }, []);

  // Resolves the target tab and its environment.
  async function prepare() {
    target.current = undefined;
    const tab = await getTargetTab();
    if (!tab?.id || !/^https?:\/\//.test(tab.url || '')) throw new Error('Unsupported tab');
    target.current = { id:tab.id, url:tab.url };
    const settings = Environment.settings((await api.storage.local.get('environment')).environment);
    const value = { current:Environment.detect(tab.url, settings), settings };
    setEnvironment(value);
    return value;
  }

  async function checkPage() {
    if (busyRef.current) return;
    cancel();
    setControlsDisabled(true);
    setStatus('Checking active tab…');
    try {
      const value = await prepare();
      setControlsDisabled(false);
      describe(value);
    } catch {
      setStatus('Open Unqork, then open Unqlock from the browser toolbar.');
    }
  }

  async function execute(request: QuickRequest, button: HTMLElement, id: FeedbackId) {
    cancel();
    busyRef.current = true;
    setBusy(true);
    setControlsDisabled(true);
    say(id, 'Running…', 'pending');
    try {
      const config = Environment.settings((await api.storage.local.get('environment')).environment);
      const current = Environment.detect(request.url, config);
      const refusal = request.action === 'log' ? null : Environment.productionRefusal(request.url, config, request.productionConfirmed === true);
      if (refusal) throw new Error(refusal === 'blocked' ? 'Production actions are disabled.' : 'Environment settings changed. Review and confirm the action again.');
      request.production = current.kind === 'production';
      request.blockProduction = config.blockProduction;
      let result: QuickResult | undefined;
      if (embedded()) {
        result = (await send({ type:'debug.execute', request }, 'Could not access the page.')).result;
      } else {
        const results = await api.scripting.executeScript({ target:{ tabId:target.current!.id }, world:'MAIN', func:runQuickAction, args:[request] });
        result = results[0]?.result as QuickResult | undefined;
      }
      say(id, result?.message || 'No result returned. Check the page before retrying.', result?.ok ? 'success' : 'error');
    } catch (error) {
      say(id, (error as Error).message || 'Could not access the page. Reopen from the toolbar; check the page before retrying.', 'error');
    } finally {
      busyRef.current = false;
      flushSync(() => { setBusy(false); setControlsDisabled(false); });
      if (!button.closest('[hidden]')) button.focus();
    }
  }

  function run(action: QuickRequest['action'], button: HTMLElement, id: FeedbackId) {
    if (!target.current || busyRef.current) return;
    const values = formRef.current;
    const production = environment?.current.kind === 'production';
    const request: QuickRequest = {
      action, confirmed:action !== 'log', url:target.current.url, productionConfirmed:production,
      key:action === 'trigger' ? values.componentKey : values.propertyKey,
      value:values.value, type:values.valueType, style:values.logStyle
    };
    if (action === 'log') { execute(request, button, id); return; }
    if (!request.key!.trim() || reserved.includes(request.key!)) {
      cancel();
      say(id, 'Enter a valid, non-reserved property or component key.', 'error');
      return;
    }
    say(id, '');
    let text = action === 'trigger'
      ? 'Run “' + request.key + '”? This may save data or call integrations.'
      : (action === 'remove' ? 'Remove' : 'Update') + ' “' + request.key + '” in this page’s in-memory data?';
    let confirm = action === 'trigger' ? 'Confirm run' : action === 'remove' ? 'Confirm removal' : 'Confirm update';
    if (production) {
      text = '⚠ PRODUCTION ENVIRONMENT\nThis action can trigger integrations or save data.\n' + text;
      confirm = action === 'trigger' ? 'Run anyway' : 'Change anyway';
    }
    flushSync(() => setPending({ request, button, feedback:id, text, confirm, production }));
    document.getElementById(production ? 'cancel-action' : 'confirm-action')?.focus();
  }

  function confirm() {
    const value = pendingRef.current;
    if (value && !busyRef.current) execute(value.request, value.button, value.feedback);
  }

  // Home runs the log directly when it can, and otherwise hands over to Debug tools to explain why not. Missing
  // site access never gets here: the button asks for it instead.
  async function logFromHome(button: HTMLElement) {
    if (busyRef.current) return;
    // Busy from the first click, so a second click while the tab is checked does not log twice.
    busyRef.current = true;
    say('home', 'Checking active tab…');
    let ready = false;
    try { await prepare(); ready = true; } catch { /* Debug tools explains unsupported pages. */ }
    busyRef.current = false;
    if (!ready) {
      say('home', '');
      pages.open('quick-page', button);
      return;
    }
    execute({ action:'log', confirmed:false, url:target.current!.url, productionConfirmed:false, style:formRef.current.logStyle }, button, 'home');
  }

  const setForm = useCallback((patch: Partial<DebugForm>) => {
    // Editing a value withdraws a pending confirmation.
    cancel();
    setFormState(previous => ({ ...previous, ...patch }));
  }, [cancel]);

  // Environment changes, such as the production guard, apply to an open Debug tools page at once.
  useStorageChange(['environment'], changes => {
    if (!target.current) return;
    cancel();
    try {
      const settings = Environment.settings(changes.environment.newValue);
      const value = { current:Environment.detect(target.current.url, settings), settings };
      setEnvironment(value);
      describe(value);
    } catch { setControlsDisabled(true); }
  });

  const value: Debug = {
    form, setForm, controlsDisabled, busy, status, productionReason, accessReason, feedback, pending,
    checkPage, run, confirm, cancel, logFromHome
  };
  return <DebugContext.Provider value={value}>{children}</DebugContext.Provider>;
}
