// SPDX-License-Identifier: Apache-2.0
/**
 * Modules: larger tools that live in their own tab and talk to the app only through the host interface
 * (src/app/host.js), so each could later become an app of its own. A module is one entry here:
 *   { id, name, title?, init(host, pane), show?(), hide?(), keydown?(event) -> handled, redraw?() }
 * main.js makes a tab and a pane for each, in this order, after the built-in tabs.
 */
import picture from './picture/index.js';

export const MODULES = [picture];
