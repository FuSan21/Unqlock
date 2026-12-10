## New in 1.10.2

- **Debugger window on macOS:** **Open in Unqlock debugger** now opens its window in Chrome on macOS, where clicking it could open nothing you could see. Both it and **Detach dev overlay** now open over the builder's own window and maximize from there, the same way on every browser and system.

## New in 1.10.1

- **Debugger windows that open in view:** **Open in Unqlock debugger** and **Detach dev overlay** now open their window the same way: maximized, or full screen when the builder is full screen, where on macOS it used to open on another desktop, out of sight. Clicking either again brings back a minimized window rather than leaving it in the Dock or taskbar, and when the browser opens no window, or blocks the pop-up, the page says why.

## New in 1.10.0

- **Site access, in one place:** Unqlock now works on Unqork's own sites from install, without asking each feature for access, and on a custom domain only once you allow it. If your browser holds access back, the home menu says so, pages that depend on it show **No access**, and controls that need it explain why and ask when clicked. Changes made in the browser's own settings show at once. The new **Site access** page lists every site with what the browser allows.
- **Collapse all containers:** a **Collapse all** button beside the canvas search collapses every container in the module, or expands them all again. **Containers when a module opens**, in **Canvas layout**, can open every module with its containers **All collapsed** or **All expanded**.
- **Setting explanations:** rest the pointer on a setting for a second, or reach it with the keyboard, to see what it does. The explanations replace most of the notes under the controls.
- **Service logs in the SSE debugger:** a run's new **Service log** view shows every module, API module and service it called as a tree on one time axis, with each call's own time, failures and bodies. **Service logs**, beside **Run**, searches Unqork's service logs by module, service, time, response and values. **Edit** beside the module ID runs another module from the same tab, and the details panel and name columns can be resized.
- **Debug tools in exports:** **Import & export** now carries **Debug tools**: its dev overlay options and the SSE debugger window's widths and switches.

## New in 1.9.2

- **Restored saves in History:** a save made by restoring an earlier one now shows a blue history badge after its name in a module's **History**. Hover it to see which save it came from, and a guide in the list connects the two. **Restored saves**, under the **History** card in **Builder panels**, is **On hover** by default; **Always** draws every guide at once.
- **Environments on promotion badges:** **Promotion badges** in **Builder panels** is now a choice: **Icon**, the rocket as before, **Environment**, which writes the environments a save was promoted to into its badge, such as *qa-qa · uat*, or **Default**, without badges.

## New in 1.9.1

- **Color themes:** a **Theme** choice above the color swatches in **Component style** swaps every group's colors at once: **Calm**, with quieter backgrounds, **High contrast**, and two themes for color vision deficiency, **Red-green safe** for protanopia and deuteranopia and **Blue-yellow safe** for tritanopia, which keep groups apart that the default colors make look alike. Colors you pick still apply on top.

## New in 1.9.0

- **Search results on the canvas:** the canvas search now lists every match in a dropdown under the field, with each component's property ID, label and type, including components inside collapsed containers that Unqork's search cannot highlight. Click one, or choose it with the arrow keys and press Enter, to open its containers, scroll to it and select it. **Search results**, under **Toolbar** in **Canvas layout**, is on by default.
- **Promoted saves in History:** a save in a module's **History** that was promoted to another environment now shows a green rocket after its name. Hover it to see where it went, who promoted it and when. **Promotion badges**, under the new **History** card in **Builder panels**, is on by default.

## Package notes

- Built with WXT from TypeScript. The popup uses React and React DOM, the only runtime dependencies; content scripts and the background are framework-free.
- Bundles are unminified. npm ci followed by npm run build reproduces both packages.
