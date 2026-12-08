# Unqlock — Chrome and Firefox

Unqlock combines Unqork + Unlock: make builder components easier to recognize.

<img src="docs/assets/extension-icon.png" width="80" height="80" alt="Unqlock icon">

A Manifest V3 extension for Chrome and Firefox. It styles 54 component types plus custom components with customizable group colors, compacts rows, arranges canvas rows, emphasizes collapsible containers, controls the visibility and width of four builder panels and the navigation tab bar, identifies environments, adds debug tools for application pages, can detach Unqork's SSE Debugger into its own window, and has its own SSE debugger that shows each server-side run step by step. The current version is recorded in package.json.

## Installation

Requires Chrome 111 or newer, or Firefox desktop 142 or newer.

- Chrome: [Unqlock on the Chrome Web Store](https://chromewebstore.google.com/detail/unqlock/mcjjmjlohiadneoaielnigjjlbibfcja)
- Firefox: [Unqlock on addons.mozilla.org](https://addons.mozilla.org/en-US/firefox/addon/unqlock)

Install from either listing, then refresh any open Unqork tab. Both listings update the extension automatically.

Unqlock works on Unqork's own sites (`*.unqork.io`) from the moment it is installed, and on a custom domain only once you allow it; see [Site access](#site-access). If your browser holds that access back, the menu says so and asks again in one click. Preferences are local to each browser and do not synchronize between Chrome and Firefox.

## Screenshots

### Compact components

Compact rows keep component names, icons and inline type badges visible, in the light theme (left) and the dark theme (right). The same layout supports subtle accents or full colored backgrounds and borders.

<p>
  <img src="docs/screenshots/SS/compact-builder-subtle-accents.png" width="100%" alt="Compact builder with subtle accents, colored icons and inline type badges, in light and dark themes">
  <img src="docs/screenshots/SS/compact-builder-full-colors.png" width="100%" alt="Compact builder with full category-colored backgrounds and borders, in light and dark themes">
</p>

### Menu and settings

Every capture shows the light theme on the left and the dark theme on the right; the popup follows your system appearance.

<p>
  <img src="docs/screenshots/SS/home-menu.png" width="49%" alt="Home menu with the current environment, switch links, quick switches, Log page data and the feature list">
  <img src="docs/screenshots/SS/component-style.png" width="49%" alt="Component style with scope, icon, label and frame switches and per-group color pickers">
  <img src="docs/screenshots/SS/canvas-layout.png" width="49%" alt="Canvas layout with Compact components, row layout switches, container options and toolbar switches">
  <img src="docs/screenshots/SS/builder-panels.png" width="49%" alt="Builder panels with visibility and width switches for each of the four panels">
  <img src="docs/screenshots/SS/environments.png" width="49%" alt="Environments with the production guard, auto-discovery and an example domain group">
  <img src="docs/screenshots/SS/import-export.png" width="49%" alt="Import and export with Copy JSON, Download file, paste and file import">
</p>

### Debug tools

Inspect page data, edit in-memory properties, or execute a component by its key on compatible Angular application pages.

<p>
  <img src="docs/screenshots/SS/debug-inspect.png" width="49%" alt="Inspect tab with console output style and Log page data action">
  <img src="docs/screenshots/SS/debug-data.png" width="49%" alt="Data tab with property key, value type switches, value and update or remove actions">
  <img src="docs/screenshots/SS/debug-execute.png" width="49%" alt="Execute tab with component key and Run component action">
</p>

The [screenshot guide](docs/screenshots/README.md) lists every capture and the five 1280 × 800 store images.

## Popup menu

The popup opens to a home menu with the everyday actions on top:

- **Update notice:** after an update that adds features, *Updated to vX.Y.Z* with **See what's new**, until you read the notes or dismiss it. The toolbar icon shows *NEW* until the popup next opens. Updates with only fixes show neither.
- **Environment strip:** the current page's environment and hostname, with **Open in …** links to the same path on the other environments in its group, and **Manage** to edit groups. Pages that are not web pages show *Open an Unqork page to see its environment*.
- **Component styling** and **Compact components** switches, the same preferences as on the feature pages.
- **Log page data**, which logs submission and cache data to the page's DevTools Console using the Console output style from Debug tools. When the page is not supported, it opens Debug tools, which explains why. In the floating menu, while the page needs [site access](#site-access) Unqlock lacks, the button is unavailable and asks for it when clicked.

Below them, features are grouped by where they apply:

- **Builder:** **Component style** (sidebar/canvas scope, icons, labels, frames and group colors), **Canvas layout** (Compact components, component labels, canvas row layout, containers and the canvas toolbar) and **Builder panels**.
- **Tools:** **Debug tools**.
- **Setup:** **Environments** (production guard, auto-discovery and domain groups), **Floating launcher** (show, fixed or draggable position, corner and environment label) and **Import & export** (settings as JSON).

**What's new**, beside the version in the header, opens the release notes for every version from 1.0.0, newest first. Releases you have not read are marked *New*, and a note's **Open …** link goes to the page that holds the feature.

Use **‹ Home** or Escape to return; focus goes back to the entry you came from. Component style has **Reset style** and Canvas layout has **Reset layout**; each resets only the settings on its own page. Settings save as you change them, and the page's status reads *Saving…* and then *Saved*.

Choices between a few options, such as the row layout positions, toolbar modes and panel settings, are side-by-side switches you can also move between with the arrow keys. Rest the pointer on a setting, or on one of its options, for a second to see what it does. Disabled settings explain why on hover and keyboard focus, such as a setting that needs Component styling or production-blocked Debug tools. Turning a parent setting off keeps the settings that depend on it.

## Canvas layout

**Compact components**, on the home menu and under Canvas layout, fits more components in the sidebar and canvas using shorter rows, smaller icon tiles and inline type badges. Names and actions remain available, and narrow headers wrap their type badge when needed. It follows the sidebar/canvas switches, works independently of color effects, and defaults off.

**Component labels**, under Canvas layout, adds each component's label after its property ID on the canvas, in a lighter weight that shortens first when space runs out. **Default** keeps Unqork's rows. **When different** adds only labels that differ from the property ID, and leaves the legacy view as it is, since it already shows such a label with the ID beneath. **Always** adds every label, including one that repeats the ID, so you can see at a glance which components have a label; in the legacy view it adds only those repeated labels. Components without a label get nothing. An edited label updates as you type in Properties, or within a second otherwise.

**Containers when a module opens**, under Canvas layout below Component labels, opens every module with all its containers collapsed (**All collapsed**) or every level expanded (**All expanded**), as soon as its canvas appears, whether you load the page or open another module. **Default** leaves them as Unqork opens them. It stops once you click or type in the builder, and works even when Component styling is off.

**Canvas row layout** places each part of a canvas row on the left, in the middle or on the right: the icon, property ID, type badge, dependency count and actions menu. Choose Details right, All left or Details in middle, or Custom to position each part with its own switch. Middle parts sit halfway between the left and right groups; a container's collapse arrow always stays last, and narrow rows wrap. It works with or without Compact components and follows the canvas switch. Native, the default, leaves Unqork's layout untouched, and rows whose structure is not recognized keep it too. Only the visual order changes: keyboard focus follows the original order, and nothing in the module is modified.

**Containers** makes panels, field groups, columns, grids and every other collapsible canvas component easier to tell apart. Containers are recognized by their collapsible structure rather than a type list, so custom collapsible types are included; collapsible areas outside the canvas, such as sidebar categories, are not affected. Each option is a separate toggle, off by default:

- **More space around containers** adds room between containers and a deeper indent for their contents.
- **Tinted container headers** fills each container header with its group's background color and adds a divider, so it reads differently from a regular row. With Full background accents also on, the header keeps a slightly stronger band than its body.
- **Nesting guide lines** draws a category-colored line down the left of each container's contents.
- **Shade by nesting depth** shades container contents a little more at each nesting level.
- **Pin headers while scrolling** keeps a container's header at the top of the canvas while you scroll through it; nested headers stack below their parent.
- **Mark where containers end** adds a small "End of" line with the container's key at the bottom of its contents.

Header effects still apply while a container is collapsed. The options follow the canvas switch.

**Toolbar** controls the canvas toolbar's search, sort and containers. Each option either uses Unqork's **Default** or changes it:

- **Search bar → Always visible** keeps the configuration search field open instead of the search button. It opens without taking focus from what you are editing. The close button and Escape clear the search instead of closing the field; Escape on an empty field moves focus out of it.
- **Search results → Dropdown**, on by default, lists everything the search matches in a dropdown under the field, in canvas order, with each component's property ID, label and type. Unqork's search also finds components inside collapsed containers but cannot highlight them; the list includes them and names the collapsed container they are in. Click a match, or choose one with the arrow keys and press Enter, to open the containers above it, scroll to it and select it, which opens its Properties. Enter without a chosen match, and Escape once the list is closed, work as they do in Unqork.
- **Collapse all → Button**, on by default, adds a labeled **Collapse all** button just before the search. While any container on the canvas is open it collapses them all, innermost first, so nested containers stay collapsed when you open their parent again; once none is open it becomes **Expand all** and opens every level. It uses each container's own chevron, so nothing is selected.
- **Sort mode → Switches** replaces the sort dropdown with Default, By Type and Alphabetical side by side, with the current mode highlighted. The switches use Unqork's own sort control and support the arrow keys. Unqork resets the sort mode when the page reloads.

These options work whether or not Component styling is on. If the builder's sort control is not recognized, Unqork's dropdown stays in place. Reset layout restores the defaults of everything on this page.

## Component style

Component style groups scope, icons and labels, component frames and colors. **Component styling** on the home menu controls the whole appearance feature, including Canvas layout; **Style sidebar components** and **Style canvas components** control all effects in their respective areas. They do not affect Debug tools. Turning a master switch off keeps the individual preferences.

Individual switches cover colored icons, tinted icon backgrounds, colored sidebar names, colored canvas type labels, distinct icon shapes, subtle left accents, full background accents and full colored borders. Colored icons, tinted icon backgrounds, colored canvas type labels and distinct shapes are on by default; the rest are off. Distinct shapes require colored icons; icon backgrounds are independent.

**Mark disabled components**, first under Component frames and on by default, sets apart canvas components whose **Disable Execution** (logic such as Decisions) or **Disabled** (inputs) is turned on in Properties, which Unqork's canvas otherwise draws like any other: the frame turns dashed and faintly hatched, its contents fade and the name is struck through. A disabled container marks only its own header and frame, not its contents.

**Theme**, above the swatches, swaps every group's colors at once: **Unqlock** (the default), **Calm**, with quieter backgrounds, **High contrast**, which keeps 7:1 between each foreground and its background, and two themes for color vision deficiency, **Red-green safe** for protanopia and deuteranopia and **Blue-yellow safe** for tritanopia. Those two keep the groups apart mostly by lightness, so they work best with Distinct icon shapes on. Choosing a theme clears colors you picked; colors picked afterwards apply on top of it.

**Colors** lists every component group, such as Input fields, Grids or Logic & processing, with a **Light** and a **Dark** pair of swatches, each a color picker. The first swatch of a pair is the **foreground**, used for icons, labels, shapes, borders and accents; the second is the **background**, used for icon tiles and full background accents. Pick only one and the other is worked out from it so labels stay readable; pick both to keep two similar groups apart, since pale backgrounds of close hues such as red and pink otherwise look alike. **Reset** beside a changed group restores the theme's colors, and Reset style restores the Unqlock theme and all of them.

## Debug tools

Debug tools has three keyboard-accessible tabs: **Inspect** for console logging, **Data** for property edits and removal, and **Execute** for component execution. Data values use Text, Number or JSON switches and a monospace editor. Each action reports feedback in its own tab. Changes and execution require an inline confirmation; Cancel, Escape, editing an input, switching tabs or leaving the page cancels it. The confirmation applies to the captured request, not later edits.

Open Unqlock on an Angular Unqork application page, then choose **Debug tools**:

- Log submission and available cache data in the page's DevTools Console, grouped or as a single object. Logs can contain sensitive data.
- Add or update an exact top-level property with text, a finite number, or a JSON object or array. Dots are literal key characters, not nested paths. Reserved prototype keys are rejected.
- Remove an existing property; the value field is ignored.
- Execute one component matching its exact key. Missing, duplicate or non-executable matches are rejected.

Edits affect in-memory submission data only; they do not save submissions or force an Angular digest. Component execution can have external effects, including saving data or calling integrations. Actions target the tab and URL captured when entering Debug tools, and refuse a changed URL. Only one top-level Angular form is supported, not embedded forms or the modern builder. No automatic actions run. Typed values are not stored, and the Console output style lasts only while the popup is open.

From the browser toolbar, Debug tools use the access a toolbar click gives the current tab, so they work on any application page you open them on. Opened from the floating launcher, they need Unqlock's [site access](#site-access) to the page, which Unqork sites have from install and a custom domain has once allowed; while it is missing, the actions are unavailable, their tooltip says what they need, and clicking one asks for it.

Debug tools also holds **Unqork dev overlay**, with two options for the builder rather than application pages: **Detach dev overlay**, see [Detached dev overlay](#detached-dev-overlay), and **Unqlock SSE debugger**, see [Unqlock SSE debugger](#unqlock-sse-debugger).

## Builder panels

**Navigation tabs** controls the tab bar Unqork shows above the canvas. **Default** keeps it. **Multi-line** keeps it too, but shows each tab's full name over as many lines as it needs instead of Unqork's shortened one, and the bar grows to fit. **Hidden** removes the bar, including its Browser Preview switcher, and keeps only the page you are on; the application and module names it showed move to the toolbar above the canvas, beside Definition and Config. When you open another module, Unqlock closes the tab you left using Unqork's own close button, so Unqork stops keeping a list of open tabs and won't restore old ones after a reload. Only tabs you've already left are closed, so Unqork's unsaved-changes prompt still appears as usual. Switching back to Default shows the bar again; tabs closed in the meantime aren't reopened. **Collapse until header hover** works with Default and Multi-line: the bar stays out of sight, with the application and module names in the toolbar as under Hidden, and appears over the toolbar while you hover Unqork's header, the bar itself, or reach it with the keyboard. No tabs are closed. Under Hidden the switch is unavailable, and its setting returns when you pick Default or Multi-line again.

**History** marks each save in a module's History that was promoted to another environment with a green rocket after its name, which Unqork's list otherwise shows only through its Promoted filter. Hover the save to see each promotion's target environment, who promoted it and when. **Promotion badges** offers **Icon**, the default rocket, **Environment**, which writes the environments the save went to into the badge, such as "qa-qa · uat", leaving out the organization prefix they share with the builder's address, and **Default**, which shows the list as Unqork does.

**Restored saves** marks each save made by restoring an earlier one with a blue history badge after its name; hover it to see which save it came from. Under **On hover**, the default, hovering the badge also draws a guide in the list from the restored save to its source and outlines the source. **Always** draws every guide at once, and **Default** shows the list as Unqork does. Unqork's list doesn't record the source, so Unqlock follows the "(Restored) …" name Unqork gives a restore, and uses the exact source once you've selected the restored save. A restore renamed afterwards shows its source after you select it, a match by date with a restorer in another time zone is marked as probable, and a source in a collapsed month or outside the current filter is named but has no guide.

**Builder panels** configures **Build Agent**, **Explore**, **Properties** and **Component tray** (including Outline) independently; each panel's options are always shown. Under **Visibility**, **Default** keeps Unqork's behavior. **Start collapsed** closes the panel once each time you enter a module or reload; you can open it afterward, and a change takes effect on your next module visit. **Always collapsed** closes it immediately and prevents reopening, including keyboard and resize-handle expansion. Its expand icon remains visible with a hover and focus explanation pointing back to Builder panels.

Under **Width**, choose **Default** for native sizing, **Custom** for a default width in pixels, or **Remember last** to keep your last width. Custom widths apply on module entry and manual expansion; dragging can override the width during that visit. Remembered widths update after a deliberate drag or keyboard resize, not after collapse or a window resize. **Use current width** captures the open panel in the active module as a custom default. Widths are constrained by Unqork's native limits and available canvas space; the saved preference is kept on smaller screens. Widths are inactive while Always collapsed is selected, but their preferences are kept.

Preferences apply across modern builder modules in this browser profile and persist after browser restarts. Each panel has **Reset**, plus **Reset all builder panels** to remove Unqlock's collapse policies and width preferences and show the navigation tab bar again; native controls resume without forcing panels open. This feature is independent of component styling and does not modify module definitions. If Unqork changes its panel implementation, unavailable default sizing is reported in settings and native dragging remains available.

## Site access

Unqlock works only where your browser allows it, and never asks for more than two kinds of site:

- **Unqork sites**, every `https://*.unqork.io` page: styling, layout, builder panels, history badges, the floating launcher, Debug tools, Detach dev overlay and the Unqlock SSE debugger. The browser grants this when Unqlock is installed, as the access its content scripts already show at install.
- **Custom domains** you save in Environments, each asked for on its own when you choose to: the environment badge and floating launcher there, and Debug tools from the launcher.

Browsers let you hold either back afterwards, for example Chrome's site access set to **On click**, or a permission removed in Firefox's add-on manager. Unqlock follows such a change at once, in every open menu:

- The home menu opens with a notice when the page you are on needs access Unqlock lacks, with **Allow access**.
- Every page whose settings depend on it shows **No access to …** under its title; its settings stay editable and apply once access is allowed.
- Controls that act on the page, such as **Log page data**, the Debug tools actions, **Detach dev overlay** and **Unqlock SSE debugger**, are unavailable, with a tooltip naming what they need. Clicking one asks for it, and an option you clicked turns on once the access arrives.
- In Chrome 133 and later, a tab on a site Unqlock lacks access to also gets Chrome's own request in the toolbar's extensions menu.

**Site access** under Setup lists each site with what the browser allows now: **Allow** asks for it, and a custom domain's **Remove** gives its access back. Your browser's extension settings show the same and can change it.

Access is asked for in the browser's own prompt wherever the menu can show it, Firefox's toolbar popup included. A floating menu in Firefox can't, so it opens a small Unqlock window instead. The window names the sites and what Unqlock will do there; **Allow access** shows the browser's prompt, and once you accept, the window finishes what was asked, such as turning an option on, and closes itself after a five-second count, or at once with **Done**. **Not now** or Escape closes it and changes nothing.

Firefox also closes its toolbar popup when a file picker opens, so **Choose file** under Import & export opens the same small window there: drop an export on it or choose the file, pick the sections to replace, and import them, as Import & export does.

## Detached dev overlay

Turn on **Detach dev overlay** under **Debug tools → Unqork dev overlay**. It's off by default, and while it's off Unqlock adds nothing for it to Unqork pages. Turning it on asks the browser for access to unqork.io sites, and turning it off gives that access back unless Unqlock SSE debugger still uses it. Unqork's dev overlay, the bottom drawer holding the SSE Debugger, then gains a **Detach dev overlay** button beside its Minimize button; builder tabs already open get it at once. Detach opens the same module in a separate window that covers the screen and shows only the overlay, and minimizes the drawer in the builder so the canvas is visible again. The detached window is a complete copy of the builder, so Execute, the event stream, Run as, the route list and every other control work as usual. Its request and response are its own, not shared with the builder tab, and it stays on the module it was opened for; click Detach again to move it to the module you're on. **Reattach dev overlay**, or simply closing the window, brings the drawer back in the builder tab. The detached window does not save Unqork's open tabs or the drawer's size, so it never overwrites the builder tab's, and Unqlock's builder features stay off inside it.

## Unqlock SSE debugger

Turn on **Unqlock SSE debugger** under **Debug tools → Unqork dev overlay**. It's off by default and independent of Detach dev overlay, so you can use either or both. Turning it on asks for the same access to unqork.io sites; turning it off gives that access back unless Detach still uses it. Unqork's dev overlay then gains an **Open in Unqlock debugger** button beside Minimize, in builder tabs already open too. To use it in place of Unqork's debugger, turn on **Use instead of Unqork's debugger**, shown under the option while it's on: Unqork's dev overlay is hidden, including its Shortcuts manager, and the **Server-Side Execute** button above the canvas opens Unqlock's debugger instead. Turn it off to get Unqork's overlay back. The button opens a maximized window of Unqlock's own for that builder tab, beside Unqork's drawer rather than in place of it; clicking it again brings the same window forward. **Full screen** in the window fills the screen, including in Firefox, which offers no full screen of its own for such windows.

The window opens on the module the builder tab is on and stays on it while the tab moves to other modules; **Edit** beside the module ID switches it to another module by its ID, loading that module's name, and clicking **Open in Unqlock debugger** again brings it to the tab's module. **Run module** (Ctrl+Enter, or Cmd+Enter on a Mac) runs it on the server the way Unqork's SSE Debugger does: from the builder tab, with your session, the **Run as** identity and role (starting from what Unqork's debugger last used, and picked from the environment's roles; under Express, **Account's own role** runs as the signed-in Express account), the **Input** JSON as submission data (the switch above it places the input as the submission's values, `data`, or for an API module under `_request`, its `query` or its `body`, drawing that wrapper as fixed lines around what you type, which changing the switch keeps; **Include metadata** below the switch adds a second JSON field sent as the body's `metadata`, beside `data`), and optionally a submission ID, **Validate after running**, **Fill data before running** and **Save to submission**. While a run is in flight, **Stop** (or Escape) stops waiting for it; Unqork may still finish it on the server, and save its result if you chose to. Saving, and any run on an environment identified as production, asks you to confirm first; when Environments blocks production actions, the module can't run there. The input panel is resizable, and **Expand** widens it for large payloads.

Each run shows a one-line result, such as *200 · Ran as Administrator · 317 ms · 3 steps · 10 values set*, and, when something failed, which component stopped the run and its message. Five views show the same run:

- **Steps** lays Unqork's event log out as lanes: one row per component, one column per step. Marks show what each component did in each step: set a value, ran, ran and waited (with the time), was queued, or failed. A **Slow** badge marks a run that took 300 ms or more, timed to the last event it caused in its step, and a wait, such as a plug-in or integrator call, of 3 seconds or more; the result line counts them and links to the slowest. Select a mark to see its value, how it got there and what it led to; lines trace its causes across the lanes and everything else fades. **Hide setup values** leaves out components that only received a value during setup, such as hidden fields filled from the input. **List** shows the log in order instead.
- **Changes** lists every value set, step by step, with the component that set it and whether it differs from your input.
- **Output** shows the resolved data the module returned, with validation errors above it.
- **Raw** shows the exact request and response, with **Copy request as fetch** to repeat it in the builder tab's console.
- **Service log** shows everything the run called, from Unqork's service logs: every module execute, API module and external service under it, as a tree on one time axis. Each bar's outline is the call's whole time and its filled part the time the call spent itself, so the call that actually took the time stands out from the callers that waited on it. **Errors only** narrows the tree to failed calls, and selecting a call shows its timing, URL, IDs and request and response bodies. Unqork writes the log a moment after the run, so the view checks again for a few seconds if it is not there yet.

**Filter keys** (or /) narrows every view to matching components; with **In values** it also finds components by the values they set, marking each match. Alt+1 to Alt+5 switch views. **Runs** lists this window's runs to compare: opening one puts its input and input shape back above, and **Rerun** runs one again with its input and options; the last 10 are kept while the window is open. To keep them after it closes, turn on **Keep past runs**, shown under Unqlock SSE debugger in Debug tools while it's on: your last 10 runs, from every debugger window, are then saved in the browser for 30 days, **Clear** removes them, and turning the option off deletes them. When a run's steps and response are too large for the browser's storage, only its input, options and result are saved: it stays in the list with its result, and **Rerun** shows the rest again. The window remembers In values and Hide setup values. **Service logs**, beside **Run** at the top of the window, searches Unqork's service logs for the environment with the filters of Unqork's Service Logs Dashboard: module ID (starting on the window's module), call type and service name, time range, response code, URL, and under **More filters** submission, user, component, root and parent service log IDs and any number of request and response values, which must all match. Results list newest first, 50 at a time, and opening one shows the tree of the run it belongs to with that call selected. Service logs are read from the builder tab with your session and kept only in the window's memory.

Unqlock's window uses an event log Unqork adds for its own debugger and runs from the builder tab; on a draft or version branch it runs the module without that branch context.

## Environments and the floating launcher

**Floating launcher** turns the launcher on or off and chooses its **Corner**: top left, top right, bottom left or bottom right. The launcher shows the Unqlock icon; click it to open the same menu as the toolbar button. The menu opens on whichever side of the launcher has more room and stays inside the window. **Position** chooses **Fixed**, which keeps it in the chosen **Corner**, or **Draggable**, which lets you drag it anywhere on the page; it stays there in that tab, across reloads and module changes, while new tabs start from the saved corner, bottom left unless you chose another under Fixed. Corner can be changed only under Fixed, and choosing Fixed returns the launcher to it. **Show environment in badge** adds the environment label beside the icon; hiding the label does not disable production safeguards.

**Environments**, also reached through **Manage** in the home strip, holds production protection and domain groups. Settings are stored in extension-local storage and persist across page reloads and browser restarts.

Visited HTTPS Unqork hosts are collected into organization groups automatically; only hostnames are saved, not page paths, queries or data. Open Unqork tabs are also checked when the extension is installed or updated. Creator, Express and standard hostname variants are grouped separately. Auto-discovery adds observed hosts only, never invents destinations and never overwrites your edits. You can disable discovery, rename groups, change environment labels, add or remove domains, and create or delete whole groups. Removed auto-discovered hosts may be collected again on a later visit while discovery is on.

Standard staging, QA, UAT, pre-production and production tokens are recognized, including stagingx, uatx and -designer variants. Ambiguous names such as qa-uatx are collected as **UNKNOWN** until you assign their environment. Unknown does not mean safe or non-production. Explicit mappings override inference, and each hostname belongs to one group only.

Production data edits and execution show a red confirmation with Cancel focused by default. **Disable Data and Execute in production** blocks these tools while keeping Inspect available. These safeguards apply only to Unqlock actions, not Unqork's own buttons. Settings changes cancel pending confirmations, and the policy is checked again before execution.

The switch links offer the other domains in the current hostname's group. Each opens a new tab, keeping protocol, port, path, query and fragment. Review URL parameters before switching; module IDs, routes and login state may differ between environments.

Environment edits save automatically when valid; invalid or incomplete entries leave the saved mapping unchanged. For custom domains, enter the group and domains, then choose **Enable automatic badges on saved custom domains**. The browser requests access only to the saved custom hostnames. Once granted, the badge loads automatically after reloads and browser restarts. Denying or revoking access keeps your mappings and production settings. Removing a custom hostname unregisters its automatic badge. A domain's access can be removed under [Site access](#site-access) or in the browser's extension settings.

## Import and export

**Import & export** moves settings to another browser or shares them with a team as JSON. **Copy JSON** puts the export on the clipboard and **Download file** saves it as `unqlock-settings-DATE.json`. The export covers Component style, Canvas layout, Builder panels (including remembered widths), Environments, Floating launcher and Debug tools (its dev overlay options and the debugger window's widths and switches); the page actions' inputs and the debugger's past runs are not included. Detach dev overlay and the Unqlock SSE debugger need access to Unqork sites, so when a file turns one on while this browser holds that access back, the import leaves it off and says to allow it under Site access. Domain groups list your organization's hostnames, so review a file before sharing it.

To import, paste the JSON and choose **Review pasted JSON**, or choose **Choose file**. Unqlock validates the whole file before changing anything, then lists the sections it contains. Chosen sections replace the current ones and the rest stay as they are; the home menu's Component styling switch is never changed by an import; Cancel or Escape leaves everything unchanged. Imported custom-domain groups need site access before their automatic badges load: open Environments and choose **Enable automatic badges on saved custom domains**. Firefox closes its toolbar popup when a file picker opens, so there **Choose file** opens a small Unqlock window to drop or choose the file, review its sections and import them. When a page does not allow the floating menu to write to the clipboard, Copy JSON shows the selected JSON to copy by hand.

## Scope and privacy

Unqlock targets the modern Unqork Config builder across HTTPS *.unqork.io subdomains. Its builder scripts load on every unqork.io page and start once the route reaches /ide/, so the builder is styled even when Unqork's module search opens it without a page load. Appearance styling does not run on unrelated domains or application pages. Unknown component types keep their native colors and icons; compact layout and canvas row layout apply when their header structure is compatible, and container options apply to any collapsible canvas component. In the canvas's legacy view, a labeled component's type line shows its property ID small and muted, apart from the type, which keeps the type's color and, when compact, its badge; in a narrow row the ID shortens first. Components drawn as a preview (inputs, buttons and content) keep their group's accent, background and border, but not icon, tile, type label, compact or row layout changes, since they show no icon or type. Logic view and UI preview are not supported. Appearance changes do not modify module definitions or submit or save anything.

The full privacy notice is in [docs/PRIVACY.md](docs/PRIVACY.md). Permissions are storage (preferences and saved domain groups), activeTab (user-invoked tools), scripting (debug tools, automatic badge and dev overlay registration, and SSE debugger runs), site access to HTTPS *.unqork.io pages, granted at install, and optional site access to each saved custom domain you allow; see [Site access](#site-access). Unqlock makes no telemetry transmissions; environment links navigate to the selected hostname with the kept URL, and executed application components may contact their own services. Submission and cache data is logged in the page, never returned to extension storage. SSE debugger runs, including their submission data, are shown in its window and kept only while it is open, unless you turn on Keep past runs: then the last 10 are saved in that window's local browser storage for at most 30 days, removed by Clear or by turning the option off, and never synced or exported. Service logs the debugger reads are kept only in its window's memory. Firefox explicitly declares no data collection. Full borders replace native border colors while enabled; focus outlines are kept. Disabling or resetting removes decorations. The builder's dark class controls the page palette; the popup follows the system appearance.

## Building from source

Requires Node.js 22 or newer and npm. The extension is written in TypeScript and built with [WXT](https://wxt.dev); the popup uses React. Run both commands from the repository root, the folder containing package.json:

```sh
npm ci
npm run build
```

Outputs:

- dist/chrome/ — unpacked Chrome build.
- dist/firefox/ — unpacked Firefox build.
- artifacts/unqlock-chrome.zip — Chrome package.
- artifacts/unqlock-firefox.zip — unsigned Firefox package.

### Loading a local build

Chrome: open chrome://extensions, enable Developer mode, choose Load unpacked and select dist/chrome. Refresh Unqork. To update an existing manual installation, rebuild into the same folder and click Reload; keeping the path keeps its identity and preferences.

Firefox: open about:debugging#/runtime/this-firefox, choose Load Temporary Add-on and select dist/firefox/manifest.json or artifacts/unqlock-firefox.zip. Refresh Unqork. Local builds are unsigned, so Firefox removes them when it restarts; permanent installation needs the signed version from [addons.mozilla.org](https://addons.mozilla.org/en-US/firefox/addon/unqlock).

Tests, versioning and store publishing are documented in [.claude/development.md](.claude/development.md).

## References

- Cross-browser APIs: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Chrome_incompatibilities
- Firefox no-data declaration: https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/
