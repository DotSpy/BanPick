import './styles.css';
import { newPreset } from './builder/edit';
import { decodePreset } from './builder/share';
import { mountBuilder, type SaveResult } from './builder/view';
import { mountLauncher } from './launcher';
import { h } from './dom';
import { themeToggle } from './theme';
import { widthControl } from './width';
import { settingsMenu } from './settings';
import { gravity, gravityControl } from './gravity';
import { installIconPreview } from './preview';
import { authChecked, currentUid, db } from './firebase';
import { firestorePresetStore } from './persist/firestore';
import { loadPreset, savePreset } from './persist/presets';
import { Room } from './room/room';
import { firestoreDraftStore } from './room/firestore';
import { mountRoom } from './room/view';
import { trackRoom } from './recent';
import { parseRoute, presetHash, roomHash } from './route';
import { builtinPresets, presetGroups } from './builtins';
import type { Preset } from './model';

const root = document.getElementById('app')!;
document.querySelector('.app-header')?.append(settingsMenu(widthControl(), themeToggle(), gravityControl(gravity({ app: root }))));
installIconPreview();
const show = (text: string) => root.replaceChildren(h('div', { className: 'error-box' }, h('p', { role: 'alert', textContent: text }), h('a', { className: 'button', href: location.pathname, textContent: 'Back to the builder' })));
const shortId = () => crypto.randomUUID().slice(0, 8);

async function resolvePreset(ref: string): Promise<Preset | string> {
  const builtin = builtinPresets.find((b) => `builtin-${b.id}` === ref);
  if (builtin) return builtin.preset;
  if (!db) return 'Firebase is not configured';
  const r = await loadPreset(firestorePresetStore(db, currentUid), ref);
  return r.ok ? r.value : `Could not load preset "${ref}". Check the link, or ask the host for a new one. (${r.error})`;
}

async function openRoom(roomId: string, presetRef: string) {
  if (!db) return show('Firebase is not configured (see README).');
  const preset = await resolvePreset(presetRef);
  if (typeof preset === 'string') return show(preset);
  const room = new Room({ store: firestoreDraftStore(db), roomId, preset, uid: await currentUid(), now: Date.now });
  await room.open();
  trackRoom(room, { roomId, presetRef, name: preset.name });
  document.title = `${preset.name} \u00b7 BanPick`;
  mountRoom(root, room, Date.now, location.href, { name: preset.name, edit: base() + presetHash(presetRef), again: base() + roomHash(shortId(), presetRef) });
}

async function openBuilder(code: string) {
  if (!code) return mountEditor(undefined, null);
  const r = await decodePreset(code);
  if (!r.ok) return show('This preset link is damaged. Ask for the link again, or start a new preset.');
  mountEditor(r.preset, null);
}

async function openSavedPreset(presetId: string) {
  const preset = await resolvePreset(presetId);
  if (typeof preset === 'string') return show(preset);
  mountEditor(preset, presetId, true);
}

function mountEditor(linked: Preset | undefined, savedId: string | null, inBuilder = false) {
  const initial = linked ?? newPreset();
  const launcherEl = h('div');
  const builderEl = h('div');
  root.replaceChildren(launcherEl);
  const firestore = db;
  const onSave = firestore
    ? async (p: Preset): Promise<SaveResult> => {
        const session = { uid: await currentUid(), now: Date.now, newId: shortId };
        const r = await savePreset(firestorePresetStore(firestore, currentUid), session, p);
        return r.ok ? { ok: true, presetId: r.value } : { ok: false, error: r.error };
      }
    : undefined;
  const builder = mountBuilder(builderEl, initial, onSave, savedId, {
    changed: (p) => { launcher.builderChanged(p); },
    saved: (p, id) => { launcher.builderSaved(p, id); },
    // Leave #preset/<id> in history so Back (or the history list) returns to this preset
    start: (id) => {
      history.replaceState(null, '', presetHash(id));
      location.assign(base() + roomHash(shortId(), id));
    },
  });
  const launcher = mountLauncher(launcherEl, { groups: presetGroups, base: base(), newId: shortId, onEditCopy: builder.set, builder: builderEl, linked: linked ? { preset: linked, ref: savedId } : undefined, startInBuilder: inBuilder,
    saveLinked: firestore ? async (p) => {
      const result = await savePreset(firestorePresetStore(firestore, currentUid), { uid: await currentUid(), now: Date.now, newId: shortId }, p);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    } : undefined });
}

const base = () => location.origin + location.pathname;

const route = parseRoute(location.hash);
window.addEventListener('hashchange', () => location.reload());
const start = authChecked.then(() =>
  route.kind === 'room' ? openRoom(route.roomId, route.presetRef)
  : route.kind === 'preset' ? openSavedPreset(route.presetId)
  : route.kind === 'builder' ? openBuilder(route.code)
  : show(route.reason));
start.catch((e) => show(String(e)));
