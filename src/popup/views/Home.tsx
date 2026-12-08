import type { ReactNode } from 'react';
import { originLabel } from '@/lib/access';
import * as Environment from '@/lib/environment';
import { useAccess } from '../access';
import { AppearanceToggle } from '../components/AppearanceToggle';
import { Button, FeatureEntry, MenuHeading, Status } from '../components/layout';
import { useDebug } from '../debug';
import { useEnvironment } from '../environment';
import { usePages } from '../pages';
import { useSettings } from '../settings';
import { useWhatsNew } from '../whats-new';

const icon = (paths: ReactNode, linecap = true) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap={linecap ? 'round' : undefined} strokeLinejoin="round">{paths}</svg>
);

// The current environment, with links to the same path on the rest of its group.
function EnvironmentStrip() {
  const { open } = usePages();
  const { config, current, target, error } = useEnvironment();
  const domains = current && config ? (config.groups.find(group => group.id === current.groupId)?.domains || []).filter(domain => domain.hostname !== current.host) : [];
  let summary: ReactNode = 'Checking environment…';
  if (error) summary = error;
  else if (config && !current) summary = 'Open an Unqork page to see its environment.';
  else if (current) summary = <><strong className="environment-kind" data-kind={current.kind}>{current.label}</strong>{' · ' + current.host}</>;
  return (
    <section id="environment-strip" className="environment-strip" aria-label="Current environment">
      <div className="strip-row">
        <p id="environment-summary" title={current?.source}>{summary}</p>
        <button id="environment-manage" className="link-button" type="button" data-page="environment-page" aria-describedby="environment-summary" onClick={event => open('environment-page', event.currentTarget)}>Manage<span aria-hidden="true"> ›</span></button>
      </div>
      <div id="environment-links">
        {domains.map(domain => {
          const shared = domains.some(other => other !== domain && other.environment === domain.environment);
          // A page that cannot be switched, such as one with credentials in its address, gets no links.
          let href: string;
          try { href = Environment.switchUrl(target!.url, domain.hostname); } catch { return null; }
          return <a key={domain.hostname} href={href} target="_blank" rel="noopener noreferrer" title={href}>{'Open in ' + Environment.labels[domain.environment] + (shared ? ' · ' + domain.hostname : '') + ' ↗'}</a>;
        })}
      </div>
    </section>
  );
}

// Says when the page the popup acts on has no site access, which the browser can withhold even for Unqork sites,
// and asks for it. It goes by itself once access is allowed, here or in the browser's settings.
function AccessNotice() {
  const access = useAccess();
  if (!access.pageMissing) return null;
  const site = originLabel(access.state.page!.origin);
  return (
    <section id="access-notice" className="update-notice access-notice" aria-label="Site access">
      <p id="access-summary">Unqlock needs access to <strong>{site}</strong> to work on this page.</p>
      <button id="access-allow" className="link-button" type="button" disabled={access.pending} aria-describedby="access-summary" onClick={() => { access.request('page'); }}>Allow access<span aria-hidden="true"> ›</span></button>
      {access.message && <p className="access-notice-status" role="status">{access.message}</p>}
    </section>
  );
}

// Names the update until its notes are read or the notice is dismissed.
function UpdateNotice() {
  const { open } = usePages();
  const { current, notice, dismiss } = useWhatsNew();
  if (!notice) return null;
  // The notice goes once the notes open, so returning lands on the What's new link in the header.
  const entry = () => document.getElementById('open-whats-new');
  return (
    <section id="update-notice" className="update-notice" aria-label="Update">
      <p id="update-summary">Updated to <strong>{'v' + current}</strong></p>
      <button id="update-open" className="link-button" type="button" aria-describedby="update-summary" onClick={() => open('whats-new-page', entry())}>See what's new<span aria-hidden="true"> ›</span></button>
      <button id="update-dismiss" className="update-dismiss" type="button" aria-label="Dismiss update notice" onClick={() => { dismiss(); entry()?.focus(); }}>×</button>
    </section>
  );
}

export function Home() {
  const { current } = usePages();
  const { busy } = useSettings();
  const debug = useDebug();
  const access = useAccess();
  return (
    <div id="home" hidden={current !== null}>
      <AccessNotice />
      <UpdateNotice />
      <EnvironmentStrip />
      <fieldset id="home-switches" className="appearance-fields quick-switches" disabled={busy}>
        <legend className="visually-hidden">Quick switches</legend>
        <AppearanceToggle setting="enabled" label="Component styling" tile onHome />
        <AppearanceToggle setting="compact" label="Compact components" tile onHome />
      </fieldset>
      <div className="home-action">
        <Button id="home-log" variant="primary" disabled={debug.busy} reason={debug.accessReason} activate={() => { access.request('page'); }} onClick={event => debug.logFromHome(event.currentTarget)}>Log page data</Button>
        <Status id="home-log-status" className="debug-feedback" state={debug.feedback.home.state}>{debug.feedback.home.text}</Status>
      </div>
      <nav id="feature-menu" aria-label="Features">
        <MenuHeading>Builder</MenuHeading>
        <FeatureEntry id="open-style" page="style-page" icon="ƒ" description="Colors, icons, labels and frames" />
        <FeatureEntry id="open-layout" page="layout-page" icon={icon(<path d="M4 6h16M4 12h16M8 18h12" />)} description="Compact, row layout and containers" />
        <FeatureEntry id="open-panels" page="panels-page" icon={icon(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M15 4v16" /></>, false)} description="Collapse and widths" />
        <MenuHeading>Tools</MenuHeading>
        <FeatureEntry id="open-quick" page="quick-page" icon={icon(<path d="m13 2-9 12h7l-1 8 10-12h-7z" />)} description="Inspect, data and execute" />
        <MenuHeading>Setup</MenuHeading>
        <FeatureEntry id="open-environment" page="environment-page" icon="◎" description="Groups and production guard" />
        <FeatureEntry id="open-launcher" page="launcher-page" icon={icon(<><rect x="3" y="3" width="18" height="18" rx="2" /><rect x="12" y="13" width="6" height="5" rx="1" /></>, false)} description="Show, corner and environment label" />
        <FeatureEntry id="open-access" page="access-page" icon={icon(<><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></>)} description="Where Unqlock can work" />
        <FeatureEntry id="open-transfer" page="transfer-page" icon={icon(<path d="M7 4v13M3 13l4 4 4-4M17 20V7M13 11l4-4 4 4" />)} description="Back up or share settings as JSON" />
      </nav>
    </div>
  );
}
