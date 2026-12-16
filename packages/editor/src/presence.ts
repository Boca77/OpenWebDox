/**
 * Who else is on the document and whether edits are reaching the server (from a
 * {@link Collaboration}), and whether this device's copy is saved (from a {@link LocalCopy}).
 */

import type { Collaboration, ConnectionState, Peer } from "./collab.js";
import type { LocalCopy } from "./offline.js";
import { stringsFor, say, type EditorLanguage, type EditorStringKey, type EditorStrings } from "./strings.js";
import { avatar, Kit, type ComponentOptions } from "./ui.js";

export interface PresenceOptions extends ComponentOptions {
  language?: EditorLanguage;
  strings?: Partial<EditorStrings>;
  /** The session to show. Presence takes its `onStatus` and `onReadOnly`. */
  collaboration?: Collaboration;
  /** This user, as the collaboration knows them. */
  name?: string;
  color?: string;
  /** This device's copy. Presence takes its `onSaved`. */
  localCopy?: LocalCopy;
  /** Also told when the server makes the document view-only. */
  onReadOnly?: () => void;
}

export class Presence {
  readonly element: HTMLElement;
  private readonly kit: Kit;
  private readonly s: EditorStrings;
  private readonly sync: HTMLElement;
  private readonly people: HTMLUListElement;
  private readonly saved: HTMLElement;
  private viewOnly = false;

  constructor(
    host: HTMLElement,
    private readonly options: PresenceOptions = {},
  ) {
    const kit = (this.kit = new Kit(options));
    const s = (this.s = stringsFor(options.language ?? "en", options.strings));
    this.element = kit.el("div", "opendox-ui opendox-presence");
    this.saved = kit.el("span", "opendox-saved", undefined, { "aria-live": "polite" });
    kit.name(this.saved, "s-saved");
    this.saved.hidden = true;
    const group = kit.el("div", "opendox-sync-group");
    kit.name(group, "sync");
    this.sync = kit.el("span", "opendox-sync", undefined, { "aria-live": "polite" });
    kit.name(this.sync, "s-sync");
    this.people = kit.el("ul", null, undefined, { "aria-label": s["people.label"] });
    kit.name(this.people, "people");
    group.append(this.sync, this.people);
    group.hidden = !options.collaboration;
    this.element.append(this.saved, group);
    host.append(this.element);

    const collab = options.collaboration;
    if (collab) {
      collab.onStatus = (state, peers) => this.status(state, peers);
      collab.onReadOnly = () => {
        this.viewOnly = true;
        this.status(collab.connectionState, collab.peers());
        options.onReadOnly?.();
      };
      this.status(collab.connectionState, collab.peers());
    }
    if (options.localCopy) options.localCopy.onSaved = (ok) => this.showSaved(ok);
  }

  destroy(): void {
    const collab = this.options.collaboration;
    if (collab) {
      collab.onStatus = undefined;
      collab.onReadOnly = undefined;
    }
    if (this.options.localCopy) this.options.localCopy.onSaved = undefined;
    this.kit.dispose();
    this.element.remove();
  }

  private status(state: ConnectionState, peers: Peer[]): void {
    const shown = this.viewOnly && state === "connected" ? "viewOnly" : state;
    this.sync.textContent = this.s[`sync.${shown}` as EditorStringKey];
    this.sync.dataset.state = shown === "viewOnly" ? "view-only" : shown;
    const name = this.options.name ?? this.s["me.default"];
    const you = this.person(say(this.s, "people.you", { name }), name, this.options.color);
    this.people.replaceChildren(you, ...peers.map((p) => this.person(p.name, p.name, p.color)));
  }

  /** One person: their initials on their caret colour, named for screen readers. */
  private person(label: string, name: string, color?: string): HTMLElement {
    const li = document.createElement("li");
    li.setAttribute("aria-label", label);
    li.title = label;
    li.append(avatar(this.kit, name, color));
    return li;
  }

  private showSaved(ok: boolean): void {
    this.saved.hidden = false;
    this.saved.dataset.state = ok ? "saved" : "failed";
    this.saved.replaceChildren(this.kit.icon(ok ? "circle-check" : "circle-alert"), this.s[ok ? "saved.ok" : "saved.failed"]);
  }
}
