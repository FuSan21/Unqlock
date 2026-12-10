import type { Stored } from './api';
import type { PageId } from '@/popup/pages';

// Release notes shown under What's new, newest first. Each version keeps the wording it shipped with,
// so older notes name the popup as it was then; `page` links only to a page that still holds the feature.
// Text takes **bold** and *italic* and nothing else.
export interface ReleaseItem {
  title: string;
  text: string;
  page?: PageId;
}

export interface Release {
  version: string;
  // The day the release was published, as YYYY-MM-DD; absent until it is.
  date?: string;
  items: ReleaseItem[];
}

export const releases: Release[] = [
  { version:'1.10.2', date:'2026-12-10', items:[
    { title:'Debugger window on macOS', text:"**Open in Unqlock debugger** now opens its window in Chrome on macOS, where clicking it could open nothing you could see. Both it and **Detach dev overlay** now open over the builder's own window and maximize from there, the same way on every browser and system.", page:'quick-page' }
  ] },
  { version:'1.10.1', date:'2026-12-10', items:[
    { title:'Debugger windows that open in view', text:"**Open in Unqlock debugger** and **Detach dev overlay** now open their window the same way: maximized, or full screen when the builder is full screen, where on macOS it used to open on another desktop, out of sight. Clicking either again brings back a minimized window rather than leaving it in the Dock or taskbar, and when the browser opens no window, or blocks the pop-up, the page says why.", page:'quick-page' }
  ] },
  { version:'1.10.0', date:'2026-12-09', items:[
    { title:"Site access, in one place", text:"Unqlock now works on Unqork's own sites from install, without asking each feature for access, and on a custom domain only once you allow it. If your browser holds access back, the home menu says so, pages that depend on it show **No access**, and controls that need it explain why and ask when clicked. Changes made in the browser's own settings show at once. The new **Site access** page lists every site with what the browser allows.", page:'access-page' },
    { title:"Collapse all containers", text:"a **Collapse all** button beside the canvas search collapses every container in the module, or expands them all again. **Containers when a module opens**, in **Canvas layout**, can open every module with its containers **All collapsed** or **All expanded**.", page:'layout-page' },
    { title:"Setting explanations", text:"rest the pointer on a setting for a second, or reach it with the keyboard, to see what it does. The explanations replace most of the notes under the controls." },
    { title:"Service logs in the SSE debugger", text:"a run's new **Service log** view shows every module, API module and service it called as a tree on one time axis, with each call's own time, failures and bodies. **Service logs**, beside **Run**, searches Unqork's service logs by module, service, time, response and values. **Edit** beside the module ID runs another module from the same tab, and the details panel and name columns can be resized.", page:'quick-page' },
    { title:"Debug tools in exports", text:"**Import & export** now carries **Debug tools**: its dev overlay options and the SSE debugger window's widths and switches.", page:'transfer-page' }
  ] },
  { version:'1.9.2', date:'2026-11-14', items:[
    { title:'Restored saves in History', text:"a save made by restoring an earlier one now shows a blue history badge after its name in a module's **History**. Hover it to see which save it came from, and a guide in the list connects the two. **Restored saves**, under the **History** card in **Builder panels**, is **On hover** by default; **Always** draws every guide at once.", page:'panels-page' },
    { title:'Environments on promotion badges', text:"**Promotion badges** in **Builder panels** is now a choice: **Icon**, the rocket as before, **Environment**, which writes the environments a save was promoted to into its badge, such as *qa-qa · uat*, or **Default**, without badges.", page:'panels-page' }
  ] },
  { version:'1.9.1', date:'2026-11-06', items:[
    { title:'Color themes', text:"a **Theme** choice above the color swatches in **Component style** swaps every group's colors at once: **Calm**, with quieter backgrounds, **High contrast**, and two themes for color vision deficiency, **Red-green safe** for protanopia and deuteranopia and **Blue-yellow safe** for tritanopia, which keep groups apart that the default colors make look alike. Colors you pick still apply on top.", page:'style-page' }
  ] },
  { version:'1.9.0', date:'2026-11-05', items:[
    { title:'Search results on the canvas', text:"the canvas search now lists every match in a dropdown under the field, with each component's property ID, label and type, including components inside collapsed containers that Unqork's search cannot highlight. Click one, or choose it with the arrow keys and press Enter, to open its containers, scroll to it and select it. **Search results**, under **Toolbar** in **Canvas layout**, is on by default.", page:'layout-page' },
    { title:'Promoted saves in History', text:"a save in a module's **History** that was promoted to another environment now shows a green rocket after its name. Hover it to see where it went, who promoted it and when. **Promotion badges**, under the new **History** card in **Builder panels**, is on by default.", page:'panels-page' }
  ] },
  { version:'1.8.1', date:'2026-11-03', items:[
    { title:'Metadata in the SSE debugger', text:"**Include metadata**, under the switch above **Input**, adds a second JSON field that is sent as the request's *metadata*, beside *data*, for every input shape. The window remembers the choice, and opening a past run or **Rerun** restores it with that run's metadata.", page:'quick-page' }
  ] },
  { version:'1.8.0', date:'2026-11-03', items:[
    { title:'Imports keep the styling switch', text:"importing **Component style** from a file no longer changes the **Component styling** switch on the home menu, just as **Reset style** leaves it alone. A file shared by a teammate who had styling turned off no longer turns it off for you.", page:'transfer-page' },
    { title:'Settings stay in step', text:"with the toolbar popup and the floating menu open together, or after importing a file in the Unqlock window, a change made in one no longer puts back the settings the other loaded earlier." },
    { title:'SSE debugger fixes', text:"a run too large to save stays in **Runs** while its window is open, **Stop** works right after **Run module**, and a saved run that failed names the step it stopped in.", page:'quick-page' }
  ] },
  { version:'1.7.3', date:'2026-11-03', items:[
    { title:'Input sent as shown', text:"the SSE debugger now sends the input as the request's *data* exactly as the fixed lines around **Input** show it, for **data**, **_request**, **query** and **body**. 1.7.2 put every shape inside an extra *data* object, so the module did not receive the input.", page:'quick-page' },
    { title:'Large runs stay in Runs', text:"with **Keep past runs** on, a run whose steps and response are too large for the browser's storage is no longer left out. It stays in **Runs** with its input, options and result, and **Rerun** runs it again to show the rest.", page:'quick-page' },
    { title:'Stop a run', text:"while a run is in flight, **Stop**, or Escape, stops waiting for it. Unqork may still finish the run on the server, and save its result if **Save to submission** was on.", page:'quick-page' },
    { title:'Lines for values integrators save', text:"selecting a value an integrator saved under its own key now draws the lines back to the integrator's run, and **How it got here** shows where it came from, as for any other value.", page:'quick-page' },
    { title:'Opening a run restores its input', text:"selecting a run in **Runs** puts its input and input shape back in the **Input** box, so you can change it and run it again.", page:'quick-page' }
  ] },
  { version:'1.7.2', date:'2026-11-03', items:[
    { title:'Input shapes in the SSE debugger', text:"the input now reaches the module: it is sent as the submission's values, which Unqork reads from *data.data*, where before the module ran without it. A switch above **Input** places it as **data**, or for an API module under **_request**, its **query** or its **body**, and shows that wrapper as fixed lines around what you type, which changing the switch keeps. The window remembers the choice, and **Rerun** restores it.", page:'quick-page' },
    { title:'Keep past runs', text:"a new option under Unqlock SSE debugger in Debug tools, off by default, saves the debugger's last 10 runs in this browser for 30 days, so they are still there when you open the window again. **Clear** removes them, and turning the option off deletes them.", page:'quick-page' }
  ] },
  { version:'1.7.0', date:'2026-11-02', items:[
    { title:'Unqlock SSE debugger', text:"a new opt-in Debug tools option adds **Open in Unqlock debugger** to Unqork's SSE Debugger drawer. It opens Unqlock's own window for that builder tab, where **Run module** runs the module on the server and shows the run at a glance: a one-line result, the component that stopped a failed run, and **Steps** with one lane per component and one column per step, so you can select any value and trace which component set it and why. **Changes**, **Output** and **Raw** show the changed values, the returned data and the exact request and response. It works beside Detach dev overlay, and asks for the same access to unqork.io sites. With **Use instead of Unqork's debugger**, shown under the option while it is on, Unqork's dev overlay is hidden and **Server-Side Execute** opens Unqlock's debugger.", page:'quick-page' },
    { title:'Rerun, Slow, value search and setup lanes in the SSE debugger', text:"**Rerun** beside a past run runs it again with its input and options. A **Slow** badge marks a run over 300 ms or a wait, such as a plug-in, over 3 seconds, and the result line links to the slowest. **In values** lets the filter find components by the values they set, and **Hide setup values** leaves out components that only received a setup value.", page:'quick-page' }
  ] },
  { version:'1.6.2', date:'2026-10-20', items:[
    { title:'Mark disabled components', text:"components whose **Disable Execution** (logic such as Decisions) or **Disabled** (inputs) is turned on in Properties now stand out on the canvas, with a dashed, hatched frame, faded contents and a struck-through name. It is the first option under Component frames and is on by default; a disabled container marks only its own header and frame.", page:'style-page' }
  ] },
  { version:'1.6.1', date:'2026-10-13', items:[
    { title:"What's new", text:"release notes for every version, opened from **What's new** beside the version in the header. After an update that adds features, the toolbar icon shows *NEW* and the home menu names the new version until you read its notes or dismiss the notice." },
    { title:'Site access and file picking in Firefox', text:'where Firefox would close the toolbar popup, site access for Debug tools from the floating launcher, Detach dev overlay and custom-domain badges, and choosing a settings file to import, now open in a small Unqlock window that names the sites and what Unqlock will do there. Detach dev overlay can now be turned on and off from the floating menu in Firefox.' }
  ] },
  { version:'1.6.0', date:'2026-10-11', items:[
    { title:'Detach dev overlay', text:"an opt-in Debug tools option adds a Detach button to Unqork's SSE Debugger drawer. It opens the module in its own window showing only the overlay, with Execute, the event stream and every menu working as usual, while the builder stays in view. Closing that window or choosing Reattach brings the drawer back. Turning the option on asks for access to unqork.io sites; while it is off, nothing is added to Unqork pages.", page:'quick-page' },
    { title:'Navigation tabs', text:"under Builder panels, the tab bar can be kept as is, shown on several lines with each tab's full name, or hidden so only the current tab is kept, with the application and module named in the toolbar. **Collapse until header hover** keeps the bar out of sight until Unqork's header is hovered.", page:'panels-page' },
    { title:'Component labels', text:"under Canvas layout, each component's label can be shown after its property ID, always or only when it differs.", page:'layout-page' },
    { title:'Legacy view', text:"canvas styling now works in Unqork's legacy view, including preview rows for inputs, buttons and content, with the property ID shown muted beside the type." },
    { title:'Draggable floating launcher', text:'Floating launcher → Position chooses Fixed, in a corner, or Draggable, anywhere on the page for that tab. The menu opens toward the side with more room.', page:'launcher-page' },
    { title:'Fixes', text:"builder features now load when Unqork's module search opens the builder without a page load, and selected rows and search matches stand out on styled rows." }
  ] },
  { version:'1.5.0', date:'2026-10-04', items:[
    { title:'Switches for builder panels', text:"each panel's Visibility (Default, Start collapsed, Always collapsed) and Width (Default, Custom, Remember last) are side-by-side switches like the canvas row layout, and every panel's options are shown at once.", page:'panels-page' },
    { title:'Switches for the canvas toolbar', text:'under Canvas layout → Toolbar, Search bar and Sort mode are switches between Default and Always visible or Switches.', page:'layout-page' },
    { title:'Save status', text:'Component style and Canvas layout show *Saving…* while a change is being saved, then *Saved*.' }
  ] },
  { version:'1.4.0', date:'2026-10-03', items:[
    { title:'Canvas toolbar', text:"under Canvas layout → Toolbar, keep the configuration search field always visible, and show the sort modes as side-by-side switches (Default, By Type, Alphabetical) instead of a dropdown. Both default to Unqork's behavior and are included in Import & export.", page:'layout-page' },
    { title:'Component colors by role', text:"components are regrouped into ten color groups by what they do: input fields, layout, grids, content, actions and navigation, logic and processing (Initializer, Decisions, Calculator, Data Workflow, Data Mapper, Timer and AI Summarizer now share one color), data and storage, integrations, charts and maps, and custom components. Custom (BYOC) components get their own color in the sidebar and on the canvas, and the Simple Grid UI block is styled with the grids. Each group has its own color, chosen to fit the role and measured to stay distinct for icons and for full backgrounds in light and dark themes, with readable text on every background. Distinct icon shapes follow their group's color.", page:'style-page' },
    { title:'Custom colors', text:"Component style → Colors replaces the color guide with pickers: per group, a foreground and a background color for the light theme and for the dark theme. Pick one color of a theme and its partner is worked out to stay readable, or pick both to keep similar groups apart. Reset restores a group's defaults, and colors travel with Component style in Import & export.", page:'style-page' },
    { title:'Controls on colored rows', text:"with Full background accents or Tinted container headers on, a row's dependency count, actions menu and container chevron take the row's own colors instead of Unqork's brand tint and gray." },
    { title:'Tinted container headers', text:"now use the group's background color, including colors you pick.", page:'layout-page' },
    { title:'Version in the popup', text:'the header shows the installed Unqlock version next to its name.' },
    { title:'By Type and Alphabetical views', text:'component styling now applies to the flat rows these sort modes show.' }
  ] },
  { version:'1.3.3', date:'2026-10-01', items:[
    { title:'Import & export', text:'back up settings or share them with your team as JSON. Copy to the clipboard or download a file, then paste or choose a file to import. A review step lists each section in the file so you can replace only Component style, Canvas layout, Builder panels, Environments or Floating launcher.', page:'transfer-page' },
    { title:'Type badge stays left', text:'with Compact components on, the type badge now sits beside the property ID instead of at the far right, and a new custom row layout starts with the type badge on the left.', page:'layout-page' }
  ] },
  { version:'1.3.2', date:'2026-10-01', items:[
    { title:'Containers in read-only modules', text:'container emphasis and container background and border colors now apply in imported and other read-only modules, where Unqork turns off dragging.' },
    { title:'Selection highlight with the left accent', text:"selected components that are not collapsible show Unqork's selection ring again when the subtle left accent is on. The hover shadow is kept as well." }
  ] },
  { version:'1.3.1', date:'2026-10-01', items:[
    { title:'Pinned headers inside Columns', text:'an expanded panel or other container placed in a Columns cell no longer has its header pushed to the bottom of the container. Containers in a column keep their normal header position, because the column cell cannot pin to the canvas.' },
    { title:'Selecting containers with a custom row layout', text:'clicking the empty part of a panel, field group or other collapsible header selects the component again, as it does natively. Only the icon, the expand arrow and the header edges toggle it.' }
  ] },
  { version:'1.3.0', date:'2026-09-30', items:[
    { title:'Reorganized popup', text:'the home menu now shows the current environment with switch links, the Component styling and Compact components switches, and Log page data. Features are grouped under Builder, Tools and Setup, and each has its own page: Component style, Canvas layout, Builder panels, Debug tools, Environments and Floating launcher. Existing preferences carry over unchanged.' },
    { title:'Canvas row layout', text:'place the icon, property ID, type badge, dependency count and actions menu of each canvas row on the left, in the middle or on the right. Choose a preset such as All left, or position each part yourself, under Canvas layout.', page:'layout-page' },
    { title:'Container emphasis', text:'separate toggles for extra spacing, tinted headers, nesting guide lines, depth shading, pinned headers while scrolling and end markers. They apply to every collapsible canvas component, including panels, field groups, columns and grids.', page:'layout-page' }
  ] },
  { version:'1.2.2', date:'2026-09-29', items:[
    { title:'Left accents with full borders', text:'left accents stay visible alongside full colored borders.' }
  ] },
  { version:'1.2.1', date:'2026-09-26', items:[
    { title:'Debug tools in Firefox', text:'Debug tools work again inside the floating menu in Firefox.' },
    { title:'Floating menu focus', text:'the floating menu keeps keyboard focus where you were typing.' }
  ] },
  { version:'1.2.0', date:'2026-09-25', items:[
    { title:'Compact components', text:'shorter sidebar and canvas rows with smaller icon tiles and inline type badges. Enable it under Component appearance → Layout.' },
    { title:'Four configurable panels', text:'control Build Agent, Explore, Properties and Component tray independently. Use native behavior, start collapsed on module entry, or keep a panel always collapsed.' },
    { title:'Panel widths', text:'use a custom default, capture the current width, or remember deliberate mouse, touch and keyboard resizing. Native limits and available space still apply.' },
    { title:'Reliable panel settings', text:'queued saves and resets, preserved keyboard focus, refreshed current-width capture, and explanations for disabled controls. Always collapsed blocks native expansion where the builder exposes supported panel methods.' }
  ] },
  { version:'1.1.0', date:'2026-09-23', items:[
    { title:'Environment tools', text:"an optional floating environment label, editable hostname groups, environment switching and an optional production block for Unqlock's Data and Execute tools." },
    { title:'Floating menu', text:'open the toolkit from any corner, or hide the launcher in General settings.' },
    { title:'Debug tools from the floating menu', text:'opened from the floating menu, Debug tools ask for access to that one hostname before acting on the page.' }
  ] },
  { version:'1.0.3', date:'2026-09-20', items:[
    { title:'Store listings', text:'the first version submitted to the Chrome Web Store and addons.mozilla.org. Both listings go live after store review.' }
  ] },
  { version:'1.0.2', date:'2026-09-20', items:[
    { title:'License', text:'Unqlock is released under the MIT license.' }
  ] },
  { version:'1.0.1', date:'2026-09-20', items:[
    { title:'Firefox add-on ID', text:'the add-on ID is now unqlock@fusan.me, kept for every later release. Remove a temporary install of 1.0.0 before loading this version; its saved preferences do not transfer.' },
    { title:'Privacy notice', text:'a privacy notice for both store listings.' }
  ] },
  { version:'1.0.0', date:'2026-09-17', items:[
    { title:'Component appearance', text:'category colors and custom icons for all 52 component types, with light and dark palettes, across Unqork subdomains. Choose colored icons, tinted icon backgrounds, colored sidebar names, colored canvas type labels, distinct icon shapes, left accents, full backgrounds and borders. **Enable component styling**, **Style sidebar components** and **Style canvas components** turn whole areas on and off while keeping your choices.' },
    { title:'Debug tools', text:'Inspect, Data and Execute tabs on Angular Unqork application pages: log submission and cache data in the DevTools Console, add, update or remove a top-level property, and execute one component by its key. Each edit and execution asks for confirmation first.' }
  ] }
];

export const key = 'whatsNew';

// `seen` is the version whose notes were last read or dismissed; `badge` keeps the toolbar's NEW until
// the popup next opens.
export interface State { seen: string | null; badge: boolean }

const parse = (version: unknown) => {
  const match = typeof version === 'string' ? /^(\d+)\.(\d+)\.(\d+)$/.exec(version) : null;
  return match ? match.slice(1).map(Number) : null;
};

export function compare(a: string, b: string) {
  const [x, y] = [parse(a) || [0, 0, 0], parse(b) || [0, 0, 0]];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

export function state(stored: Stored): State {
  return { seen:parse(stored?.seen) ? stored.seen : null, badge:stored?.badge === true };
}

// Releases up to the installed version, newest first, leaving out notes written ahead of a release.
export const shipped = (current: string) => releases.filter(release => compare(release.version, current) <= 0);

// Releases after `seen`. Only a minor or major release brings a notice; a patch's fixes wait to be read.
export const unseen = (seen: string | null, current: string) => seen ? shipped(current).filter(release => compare(release.version, seen) > 0) : [];
export const notify = (seen: string | null, current: string) => unseen(seen, current).some(release => parse(release.version)![2] === 0);
