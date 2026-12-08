import { defaultsOf, layoutKeys } from '@/lib/appearance';
import * as Labels from '@/lib/label-settings';
import * as RowLayout from '@/lib/row-layout';
import * as Toolbar from '@/lib/toolbar-settings';
import { AppearanceToggle } from '../components/AppearanceToggle';
import { Segmented, Select, type Option } from '../components/controls';
import { Note, Page, PageFooter, SettingsHeading } from '../components/layout';
import { useSettings } from '../settings';

const presetOptions: Option<string>[] = [['native', 'Native'], ...Object.entries(RowLayout.presets).map(([id, preset]) => [id, preset.label] as const), ['custom', 'Custom']];
const slotOptions = RowLayout.slots.map(slot => [slot, slot[0].toUpperCase() + slot.slice(1)] as const);

// Why canvas row settings are unavailable, given the switches they depend on.
const canvasReason = (appearance: { enabled: boolean; canvas: boolean }, use: string) => !appearance.enabled ? 'Turn on Component styling on the home menu to ' + use + '.' : !appearance.canvas ? 'Turn on Component style → Style canvas components to ' + use + '.' : '';

function RowLayoutSettings() {
  const { appearance, rowLayout, save } = useSettings();
  const reason = canvasReason(appearance, 'arrange canvas rows');
  return (
    <>
      <Select id="row-preset" label="Canvas row layout" inline help="Place each part of a canvas row on the left, in the middle or on the right." options={presetOptions} value={RowLayout.preset(rowLayout)} reason={reason}
        onChange={value => save({ rowLayout:{ ...rowLayout, ...RowLayout.presets[value]?.positions, enabled:value !== 'native' } })} />
      {/* Section controls only appear while a layout applies; the select explains why otherwise. */}
      <div id="row-sections" hidden={Boolean(reason) || !rowLayout.enabled}>
        {(Object.entries(RowLayout.sections) as [RowLayout.Section, string][]).map(([id, name]) => (
          <Segmented key={id} name={'row-' + id} legend={name} label={name} optionLabel={slot => name + ' ' + slot} options={slotOptions} value={rowLayout[id]}
            onChange={slot => save({ rowLayout:{ ...rowLayout, [id]:slot, enabled:true } })} />
        ))}
      </div>
    </>
  );
}

function LabelSettings() {
  const { appearance, canvasLabels, save } = useSettings();
  return (
    <Segmented name="component-labels" legend="Component labels" label="Component labels" help="Shows each component's label after its property ID."
      optionHelp={{ different:'Adds a label only when it differs from the property ID.', always:'Adds every label, even one that repeats the ID.' }} options={Labels.modes} value={canvasLabels}
      reason={canvasReason(appearance, 'show component labels')} onChange={mode => save({ canvasLabels:mode })} />
  );
}

// Works without Component styling too: it only uses Unqork's own chevrons.
function OpeningSettings() {
  const { canvasToolbar, save } = useSettings();
  return (
    <Segmented name="containers-opened" legend="Containers when a module opens" label="Containers when a module opens" optionHelp={{ collapsed:'Collapses every container as a module loads.', expanded:'Expands every level as a module loads.' }} options={Toolbar.openedModes}
      value={canvasToolbar.opened} onChange={mode => save({ canvasToolbar:{ ...canvasToolbar, opened:mode } })} />
  );
}

// A short tooltip on each toolbar control's added option.
// What each control's own option adds, shown on hovering that option.
const toolbarHelp: Record<Toolbar.ToolbarControl, string> = {
  search: 'Keeps the search field open.',
  results: 'Lists matches under the field, including ones in collapsed containers.',
  sort: 'Shows the sort modes side by side.',
  containers: 'Adds a button before the search that collapses or expands every container.'
};
// Search first, then sort, then the containers button.
const toolbarOrder: Toolbar.ToolbarControl[] = ['search', 'results', 'sort', 'containers'];

// Toolbar controls work without Component styling, since they only use Unqork's own controls.
function ToolbarSettings() {
  const { canvasToolbar, save } = useSettings();
  return (
    <div id="toolbar-controls">
      {toolbarOrder.map(id => (
        <Segmented key={id} name={'toolbar-' + id} legend={Toolbar.controls[id].label} label={Toolbar.controls[id].label} optionHelp={{ always:toolbarHelp[id] }}
          options={[['native', 'Default'], ['always', Toolbar.controls[id].always]] as const} value={canvasToolbar[id]} inputProps={() => ({ 'data-toolbar':id })}
          onChange={mode => save({ canvasToolbar:{ ...canvasToolbar, [id]:mode } })} />
      ))}
    </div>
  );
}

export function CanvasLayout() {
  const { appearance, busy, status, save } = useSettings();
  return (
    <Page id="layout-page" access="note">
      <fieldset id="layout-fields" className="appearance-fields" disabled={busy}>
        <AppearanceToggle setting="compact" label="Compact components" help="Shorter rows with clear type badges." />
        <LabelSettings />
        <OpeningSettings />
        <SettingsHeading>Row layout</SettingsHeading>
        <RowLayoutSettings />
        <SettingsHeading>Containers</SettingsHeading>
        <AppearanceToggle setting="containerSpacing" label="More space around containers" />
        <AppearanceToggle setting="containerHeaders" label="Tinted container headers" />
        <AppearanceToggle setting="containerGuides" label="Nesting guide lines" />
        <AppearanceToggle setting="containerDepth" label="Shade by nesting depth" />
        <AppearanceToggle setting="containerSticky" label="Pin headers while scrolling" />
        <AppearanceToggle setting="containerEnd" label="Mark where containers end" />
        <SettingsHeading>Toolbar</SettingsHeading>
        <ToolbarSettings />
      </fieldset>
      <PageFooter resetId="reset-layout" resetText="Reset layout" statusId="layout-status" status={status} busy={busy}
        onReset={() => save({ appearance:{ ...appearance, ...defaultsOf(layoutKeys) }, rowLayout:RowLayout.settings(), canvasToolbar:Toolbar.settings(), canvasLabels:Labels.mode(undefined) })} />
    </Page>
  );
}
