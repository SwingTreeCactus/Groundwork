/* RV app: forms and flows (add/edit RV, quick add, record visit, stage, archive, snooze). */
(function (root) {
  'use strict';
  const RV = (root.RV = root.RV || {});
  const { h, icon } = RV.dom;
  const U = RV.util, L = RV.logic, ST = RV.store, UI = RV.ui;
  const S = ST.S;
  const { sheet, field, toast, confirmDialog, pick, lbl } = UI;

  function select(options, current, props) {
    const sel = h('select', props || {});
    options.forEach((o) => sel.appendChild(h('option', { value: o.value, selected: o.value === current }, o.label)));
    return sel;
  }
  const activeStages = () => S.settings.stages.filter((s) => !s.closed);
  const stageOptions = () => activeStages().map((s) => ({ value: s.id, label: s.name }));
  // imports offer the three stages people see: Potential, RV (Initial Call) and the study stage
  const importStageOptions = () => L.shownStages(S.settings).map((x) => ({ value: x.ids[0], label: x.name }));

  // ---------- area pick list: choose a saved area, or add one (matched to an existing name ignoring case) ----------
  const areaKey = (x) => String(x || '').trim().replace(/\s+/g, ' ').toLowerCase();
  function areaPicker(current) {
    const sel = h('select', { 'aria-label': lbl('neighborhood') });
    const NEW = '__new__';
    let value = String(current || '').trim();
    const render = () => {
      const names = ST.neighborhoods();
      if (value && !names.some((n) => n === value)) names.push(value);
      sel.replaceChildren(h('option', { value: '' }, '(none)'),
        ...names.map((n) => h('option', { value: n, selected: n === value }, n)),
        h('option', { value: NEW }, '+ Add new ' + lbl('neighborhood').toLowerCase() + '…'));
      sel.value = value;
    };
    sel.addEventListener('change', async () => {
      if (sel.value !== NEW) { value = sel.value; return; }
      sel.value = value;
      const typed = await UI.textPrompt({ title: 'New ' + lbl('neighborhood').toLowerCase(), placeholder: 'Name' });
      const name = String(typed || '').trim().replace(/\s+/g, ' ');
      if (!name) return;
      const existing = ST.neighborhoods().find((n) => areaKey(n) === areaKey(name));
      if (existing) { value = existing; if (existing !== name) toast('Already on the list as ' + existing); }
      else { ST.saveSettings((st) => { st.lists.neighborhoods = U.uniq(st.lists.neighborhoods.concat(name)); }); value = name; }
      render();
    });
    render();
    return { el: sel, get: () => value, set: (v) => { value = String(v || ''); render(); } };
  }

  // ---------- best days: tap any weekdays ----------
  function daysPicker(initial) {
    let days = (initial || []).slice();
    const box = h('div', { class: 'daypick', role: 'group', 'aria-label': 'Best days' });
    const render = () => box.replaceChildren(...U.DAYS3.map((d, i) => h('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(days.includes(i)), 'aria-label': U.DAYS[i],
      onclick: () => { days = days.includes(i) ? days.filter((x) => x !== i) : days.concat(i); render(); },
    }, d)));
    render();
    return { el: box, get: () => days.slice().sort((a, b) => a - b), set: (v) => { days = (v || []).slice(); render(); } };
  }

  // ---------- note cleanup with Claude (shared helper, or the person's own key in Settings > Note cleanup) ----------
  // Tidies a dictated note; things to bring up next time move into Discuss next time (when that field is given).
  // v2.37: phrases the cleanup could not resolve, under the note; a tap selects the words in the note
  function showUnsure(text, btn, list) {
    const box = btn.parentNode;
    if (!box) return;
    const old = box.parentNode && box.parentNode.querySelector('.unsure');
    if (old) old.remove();
    if (!list.length) return;
    const el = h('div', { class: 'unsure', role: 'note' }, h('span', { class: 'lbl' }, 'Worth a look'),
      list.map((p) => h('button', { type: 'button', class: 'chip', onclick: () => {
        const i = text.value.indexOf(p);
        text.focus();
        if (i >= 0) try { text.setSelectionRange(i, i + p.length); } catch (e) { /* ignore */ }
      } }, '\u201C' + p + '\u201D')));
    box.parentNode.insertBefore(el, box.nextSibling);
    text.addEventListener('input', () => el.remove(), { once: true });
  }
  // v2.39: when the cleaned note says when someone is home ("works nights"), one tap saves it as best days
  const PARTW = { morning: 'mornings', afternoon: 'afternoons', evening: 'evenings' };
  const availText = (av) => [av.days.length === 7 ? 'most days' : av.days.map((d) => U.DAYS3[d]).join(', '), PARTW[av.part] || ''].filter(Boolean).join(' · ');
  function showAvail(text, btn, av, apply) {
    const box = btn.parentNode;
    if (!box) return;
    const old = box.parentNode && box.parentNode.querySelector('.availnote');
    if (old) old.remove();
    if (!av || !apply) return;
    const go = h('button', { type: 'button', class: 'btn sm', onclick: () => { apply(av); go.replaceWith(h('span', { class: 'muted small' }, 'Saved')); } }, av.days.length ? 'Set as best days' : 'Save as best time');
    const el = h('div', { class: 'availnote', role: 'note' }, h('div', { class: 'at' }, h('span', { class: 'lbl' }, 'Likely home'), h('span', null, availText(av)),
      h('span', { class: 'muted small' }, '\u201C' + av.phrase + '\u201D')), go);
    box.parentNode.insertBefore(el, box.nextSibling);
  }
  // v2.41: topic chips on New contact and Record a visit, in the same order as Today (campaign topics first).
  // Picking one notes "Topic: X", fills the plan with its linking question if empty, and remembers the topic.
  function topicChips(text, nextField, onPick) {
    const list = RV.screens && RV.screens.todayTopics ? RV.screens.todayTopics() : ST.featuredTopics();
    if (!list.length) return null;
    const box = h('div', { class: 'chips tchips' });
    const pick = (t, b) => {
      const tag = 'Topic: ' + t.title;
      if (!text.value.includes(tag)) {
        const cur = text.value.replace(/\s+$/, '');
        text.value = (cur ? cur + '\n' : '') + tag + '\n';
        text.dispatchEvent(new CustomEvent('cleaned')); // resize without opening the full-screen writing view
      }
      if (nextField && t.next && !nextField.value.trim()) { nextField.value = t.next; nextField.dispatchEvent(new Event('input')); }
      box.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
      onPick(t);
    };
    list.forEach((t) => { const b = h('button', { type: 'button', class: 'chip' + (t._camp ? ' camp' : ''), onclick: () => pick(t, b) }, t.title); box.append(b); });
    return h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'Topic'), box);
  }

  function cleanupButton(text, nextField, onAvail) {
    if (!RV.ai || !RV.ai.available()) return null;
    const label = h('span', null, 'Clean up');
    const btn = h('button', { class: 'btn sm cleanup', type: 'button' }, icon('sparkle', 16), label);
    btn.addEventListener('click', async () => {
      const next = typeof nextField === 'function' ? nextField() : nextField;
      const note = text.value.trim();
      if (!note) { toast('Nothing to clean up yet'); text.focus(); return; }
      const before = { note: text.value, next: next ? next.value : '' };
      btn.disabled = true; btn.classList.add('busy'); label.textContent = 'Cleaning up…';
      try {
        const r = await RV.ai.cleanUp({ note, discussNext: next ? next.value : '' });
        if (!text.isConnected) return;
        if (text.value !== before.note) { toast('The note changed while Claude worked, so it was left as is.'); return; }
        text.value = r.note;
        const moved = !!next && r.discussNext !== before.next.trim();
        if (next) next.value = r.discussNext;
        text.dispatchEvent(new CustomEvent('cleaned'));
        showUnsure(text, btn, r.unsure || []);
        showAvail(text, btn, r.availability, onAvail);
        toast(moved ? 'Cleaned up. Added to Discuss next time.' : 'Cleaned up', {
          seconds: 6, actions: [{ label: 'Undo', fn: () => { text.value = before.note; if (next) next.value = before.next; text.dispatchEvent(new CustomEvent('cleaned')); showUnsure(text, btn, []); showAvail(text, btn, null); } }],
        });
      } catch (e) {
        toast(RV.ai.AiError && e instanceof RV.ai.AiError ? e.message : 'Could not clean up the note.', { seconds: 5 });
      } finally {
        btn.disabled = false; btn.classList.remove('busy'); label.textContent = 'Clean up';
      }
    });
    return btn;
  }

  // v2.44: Clean up under every field that records a visit or something about the person (not on short fields)
  function cleanupRow(text, nextField, onAvail) {
    const b = cleanupButton(text, nextField, onAvail);
    return b ? h('div', { class: 'note-tools' }, b) : null;
  }

  // ---------- add / edit RV ----------
  // One form. New: Name, Address, Area, Visit notes (the first visit), with More details expanding the rest in place and household notes at the foot.
  // Filled in for a new contact: Initial Call, House to house, today as a best day, the running campaign.
  // Edit: everything shown.
  const HOUSE = 'House to house';
  // New / Edit offer three stages: the first (Potential), RV, and the study stage. The garden moves people
  // through Initial Call, Cultivating and Return Visit on its own, so "RV" keeps whichever of those they are in
  // (a new contact starts at Initial Call). Move to stage in the menu offers the same three.
  function stageChoices(cur) {
    const act = activeStages();
    const first = act[0], study = act.find((x) => x.study || x.id === 'study') || act[act.length - 1];
    const middle = act.filter((x) => x !== first && x !== study);
    const rvVal = middle.some((x) => x.id === cur) ? cur : (middle[0] || first).id;
    const options = [{ value: first.id, label: first.name }];
    if (middle.length) options.push({ value: rvVal, label: lbl('rv') });
    if (study !== first) options.push({ value: study.id, label: study.name });
    const value = cur === first.id || cur === study.id ? cur : rvVal;
    return { options, value };
  }
  function rvForm(existing, opts) {
    opts = opts || {};
    // v2.32: draft = a person found in imported notes, edited before import (nothing is saved here; onDone gets the fields)
    const draft = opts.draft || null;
    const rv = existing || draft || {};
    const isNew = !existing && !draft;
    const isClosed = !isNew && L.isClosed(S.settings, rv);
    const howMetDefault = isNew ? (S.settings.lists.howMet.includes(HOUSE) ? HOUSE : '') : (rv.howMet || '');
    const f = {
      name: h('input', { type: 'text', value: rv.name || opts.name || '', autocomplete: 'off', 'data-autofocus': true, required: true, placeholder: isNew ? 'Name or household' : '' }),
      address: h('input', { type: 'text', value: rv.address || '', autocomplete: 'off' }),
      neighborhood: areaPicker(rv.neighborhood),
      visit: h('textarea', { placeholder: 'What you talked about today', 'aria-label': 'Visit notes', style: { minHeight: '96px' } }),
      phone: h('input', { type: 'tel', value: rv.phone || '', autocomplete: 'off' }),
      howMet: select([{ value: '', label: '(not set)' }].concat(
        S.settings.lists.howMet.concat(rv.howMet && !S.settings.lists.howMet.includes(rv.howMet) ? [rv.howMet] : []).map((x) => ({ value: x, label: x }))), howMetDefault),
      stage: (() => {
        const sc = stageChoices(rv.stage || (S.settings.stages.find((s) => s.id === 'initial') || activeStages()[0]).id);
        // v2.46: Archive is one of the stage choices when editing (saving with it asks for the reason)
        const opts = existing && !isClosed && S.settings.stages.some((s) => s.closed) ? sc.options.concat([{ value: '__archive', label: lbl('archive') + '…' }]) : sc.options;
        return select(opts, sc.value);
      })(),
      publication: h('input', { type: 'text', value: rv.publication || '', list: 'pub-list', autocomplete: 'off', placeholder: 'Publication' }),
      progress: h('input', { type: 'text', value: rv.progress || '', autocomplete: 'off', placeholder: 'e.g. Lesson 3' }),
      nextStart: h('input', { type: 'text', value: rv.nextStart || '', autocomplete: 'off', placeholder: 'e.g. Lesson 4' }),
      notes: h('textarea', { value: rv.notes || '', placeholder: isNew ? 'Family, work, pets. Not about this visit.' : 'Family, work, pets' }),
      whatsNext: h('textarea', { value: rv.whatsNext || '', placeholder: 'Bring next time', style: { minHeight: '64px' } }),
      tags: h('input', { type: 'text', value: (rv.tags || []).join(', '), list: 'tag-list', placeholder: 'Separate with commas' }),
    };
    // Geotag: coordinates live only here, in the form. The popup suggests a street address to edit first.
    let geo = rv.geo || null;
    const geoRow = h('div', { class: 'georow' });
    function paintGeo() {
      // v2.50: geotagged with no area yet: take the area whose shape holds the spot
      if (geo && RV.areas && !f.neighborhood.get()) { const a = RV.areas.areaAt(S.settings, geo); if (a) f.neighborhood.set(a); }
      geoRow.replaceChildren(...[
        // new record: just the button (a check once tagged); editing: the coordinates and an x to delete them
        h('button', { class: 'btn sm', type: 'button', onclick: geotag, 'aria-label': geo ? 'Geotagged; tag again' : 'Geotag' }, icon(isNew && geo ? 'check' : 'navigation', 16), isNew && geo ? 'Geotagged' : 'Geotag'),
        geo && !isNew ? h('span', { class: 'geoval' }, RV.geo.label(geo)) : null,
        geo && !isNew ? h('button', { class: 'iconbtn sm', type: 'button', 'aria-label': 'Delete coordinates', onclick: () => { geo = null; paintGeo(); } }, icon('x', 16)) : null,
      ].filter(Boolean));
    }
    async function geotag() {
      const btn = geoRow.querySelector('button');
      btn.disabled = true; btn.lastChild.textContent = 'Locating…';
      let pt;
      try { pt = await RV.geo.here(); } catch (e) { toast(e.message); paintGeo(); return; }
      // an address is already filled in: take the coordinates, and add a missing city or ZIP from the
      // lookup (street part untouched). No popup. Offline: coordinates only.
      if (f.address.value.trim()) {
        // v2.62: far from the typed address, ask before pinning
        if (RV.recheck) { btn.lastChild.textContent = 'Checking…'; if (!(await RV.recheck.pinOk(f.address.value, pt, rv))) { paintGeo(); return; } }
        geo = pt;
        btn.lastChild.textContent = 'Finding address…';
        const parts = await RV.geo.lookup(pt);
        if (parts) f.address.value = RV.geo.completeAddress(f.address.value, parts);
        paintGeo();
        return;
      }
      btn.lastChild.textContent = 'Finding address…';
      const sug = await RV.geo.suggest(pt);
      paintGeo();
      // no autofocus: the keyboard would cover the suggestion; tap the field to edit it
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      const addr = h('input', { type: 'text', value: sug || f.address.value, autocomplete: 'off', placeholder: 'Street address' });
      sheet('Geotag', (closeG) => h('form', { onsubmit: (e) => { e.preventDefault(); geo = pt; f.address.value = addr.value.trim(); paintGeo(); closeG(); } },
        h('div', { class: 'muted small', style: { marginBottom: '10px' } }, RV.geo.label(pt)),
        field(sug ? 'Suggested address' : 'Address', addr),
        h('div', { class: 'actions' },
          h('button', { class: 'btn', type: 'button', onclick: () => closeG() }, 'Cancel'),
          h('button', { class: 'btn primary', type: 'submit' }, 'Save'))), { noFocus: true });
    }
    paintGeo();
    const camp = isNew ? ST.activeCampaign() : null;
    let newTopic = null;
    const campOn = h('input', { type: 'checkbox', checked: true });
    const tagList = h('datalist', { id: 'tag-list' }, ST.allTags().map((t) => h('option', { value: t })));
    const pubList = h('datalist', { id: 'pub-list' }, ST.publications().map((n) => h('option', { value: n })));
    const studyBox = h('div', null, field('Publication', f.publication), h('div', { class: 'two' }, field('Last covered', f.progress), field('Start next time', f.nextStart)));
    const nextField = field('Discuss next time', f.whatsNext);
    const syncStudy = () => {
      const study = L.isStudyStage(S.settings, isClosed ? rv.stage : f.stage.value);
      studyBox.hidden = !study;
      nextField.hidden = study && !f.whatsNext.value.trim(); // studies use Start next time instead
    };
    f.stage.addEventListener('change', syncStudy);
    syncStudy();
    // v2.49: New contact: two buttons, Potential and RV, kept in step with the Stage list in More details
    const quickStage = isNew ? (() => {
      const sc = stageChoices(f.stage.value);
      const two = sc.options.slice(0, 2);
      if (two.length < 2) return null;
      const box = h('div', { class: 'seg qstage', role: 'group', 'aria-label': 'Stage' });
      const paint = () => [...box.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === f.stage.value)));
      two.forEach((o) => box.appendChild(h('button', { type: 'button', 'data-v': o.value, onclick: () => {
        f.stage.value = o.value; f.stage.dispatchEvent(new Event('change')); paint();
      } }, o.label)));
      f.stage.addEventListener('change', paint);
      paint();
      return { el: box, paint };
    })() : null;
    const bestDays = daysPicker(isNew ? [new Date().getDay()] : draft ? (draft.bestDays || []) : L.bestDaysOf(rv));
    const visitsBox = (visits, nextVisit, title) => (visits && visits.length) || nextVisit ? h('div', { class: 'fillvisits' },
      h('div', { class: 'fillvh' }, title),
      (visits || []).map((v) => h('div', null, h('b', null, U.fmtDate(v.date) + ' '), v.type === 'nh' ? lbl('notHome') : v.text)),
      nextVisit ? h('div', { class: 'muted' }, 'Next visit: ' + U.fmtDate(nextVisit)) : null) : null;
    // v2.32: Fill from a note (new contacts): paste or screenshots, read by Claude, fills the form to check
    let filled = null;
    const fillBox = isNew && !opts.noFill && RV.ai && RV.ai.available() && RV.notesImport ? h('div', { class: 'fillbox' }) : null;
    const fillVisits = h('div');
    const customInputs = (S.settings.customFields || []).map((c) => ({ c, input: h('input', { type: 'text', value: (rv.custom || {})[c.id] || '' }) }));
    // v2.58: a new contact's next visit, set right here
    let nextDraft = null;
    const nextVisitField = isNew ? RV.next.field(null, null, (v) => { nextDraft = v; }, 'Next visit') : null;

    return sheet(draft ? 'Edit details' : isNew ? 'New contact' : 'Edit contact', (close) => {
      const more = h('div', { class: 'more-fields' },
        field('Phone', f.phone),
        // v2.58: New contact has only the Potential / RV switch for the stage (no second Stage menu here)
        h('div', { class: isClosed || isNew ? '' : 'two' }, isClosed || isNew ? null : field('Stage', f.stage), field('How we met', f.howMet)),
        studyBox,
        // v2.61.2: a new contact's household notes sit at the bottom of the form, always shown
        isNew ? null : field('Household notes', f.notes),
        isNew ? null : cleanupRow(f.notes, null),
        draft ? visitsBox(draft.visits, draft.nextVisit, 'From the note, added on import') : null,
        // v2.58: no best days picker for a new contact (Likely home learns it from visits); no tags anywhere
        isNew ? null : h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'Best days to find them home'), bestDays.el),
        isNew ? null : nextField,
        isNew ? null : (() => { const r = cleanupRow(f.whatsNext, null); if (r) r.classList.add('nexttools'); return r; })(),
        customInputs.map((ci) => field(ci.c.name, ci.input)),
        camp ? h('label', { class: 'check' }, campOn, 'Part of the ' + camp.title + ' campaign') : null,
        !existing ? null : h('button', {
          class: 'btn danger', type: 'button', style: { width: '100%', marginTop: '8px' },
          onclick: async () => {
            const ok = await UI.confirmDialog({ title: 'Delete ' + rv.name + '?', message: 'This removes the record and its timeline. To keep a record of someone who should not be contacted, archive them instead.', confirmText: 'Delete', danger: true });
            if (!ok) return;
            close();
            ST.deleteRv(rv.id);
            location.hash = '#/rvs';
            toast('Deleted ' + rv.name);
          },
        }, icon('trash', 18), 'Delete this contact'));
      more.hidden = isNew;
      const moreBtn = isNew ? h('button', { class: 'btn ghost more-btn', type: 'button', onclick: () => { more.hidden = false; moreBtn.hidden = true; } }, icon('down', 18), 'More details') : null;

      const form = h('form', {
        onsubmit: async (e) => {
          e.preventDefault();
          const name = f.name.value.trim();
          if (!name) { f.name.focus(); return; }
          const data = {
            name, address: f.address.value.trim(), neighborhood: f.neighborhood.get(), phone: f.phone.value.trim(),
            howMet: f.howMet.value, bestDays: isNew ? undefined : bestDays.get(), dayPrimary: null, daySecondary: null, whatsNext: f.whatsNext.value.trim(),
            publication: f.publication.value.trim(), progress: f.progress.value.trim(), nextStart: f.nextStart.value.trim(),
            notes: f.notes.value.trim(), tags: (rv.tags || []).slice(),
            geo,
            custom: Object.assign({}, rv.custom || {}),
          };
          customInputs.forEach((ci) => { data.custom[ci.c.id] = ci.input.value.trim(); });
          if (isNew && nextDraft) Object.assign(data, RV.next.fields(nextDraft));
          if (data.bestDays === undefined) delete data.bestDays;
          if (draft) { data.stage = f.stage.value; close(); if (opts.onDone) opts.onDone(data); return; }
          const changedKey = isNew || data.address !== (rv.address || '') || data.phone !== (rv.phone || '');
          if (changedKey && (data.address || data.phone)) {
            const dups = L.duplicateMatches(data, S.rvs, rv.id);
            if (dups.length) {
              const dnc = dups.find((d) => L.isDNC(S.settings, d));
              const ok = await confirmDialog({
                title: dnc ? 'Do not call on file' : 'Possible duplicate',
                message: dups.slice(0, 3).map((d) => d.name + (d.address ? ' (' + d.address + ')' : '') + (L.isDNC(S.settings, d) ? ': Do not call' : '')).join('\n') +
                  (dnc ? '\n\nA record with the same address or phone is marked Do not call.' : '\n\nThe same address or phone is already saved.'),
                confirmText: 'Save anyway', danger: !!dnc,
              });
              if (!ok) return;
            }
          }
          let saved;
          const fromNote = filled ? filled.visits.map((v) => ({ type: v.type, at: new Date(v.date + 'T12:00:00').toISOString(), text: v.text })) : [];
          if (filled && filled.nextVisit) data.nextVisit = filled.nextVisit;
          if (isNew && fromNote.length && !f.visit.value.trim()) {
            // filled from an older note and nothing about today: the note's visits are the timeline
            data.stage = f.stage.value;
            saved = ST.addRv(data);
            fromNote.forEach((v) => ST.addEntry(saved.id, v.type, { text: v.text, imported: true }, v.at));
            toast('Added ' + saved.name, { actions: [{ label: 'Open', fn: () => { location.hash = '#/rv/' + saved.id; } }] });
          } else if (isNew) {
            const tagged = camp && campOn.checked ? camp : null;
            const typed = f.visit.value.trim();
            let text = typed;
            if (!text) text = L.quickAddFallback(tagged, []); // v2.41: campaign only (topics are picked with the chips)
            if (newTopic) data.lastTopic = newTopic;
            const isFirstStage = S.settings.stages[0].id === f.stage.value;
            data.stage = f.stage.value;
            data.campaignId = tagged ? tagged.id : null;
            // v2.61.2: the visit notes are the first visit for every stage (they used to go to household notes for a
            // Potential); household notes come only from their own field
            // garden: created as Initial Call, this first conversation is link 1 of the chain; created at a
            // later stage, that stage's chain starts empty (no credit for the stage it was created in)
            const plantedAt = new Date(Date.now() - 1).toISOString();
            if (!isFirstStage && RV.garden && RV.garden.kindFor(S.settings, data.stage) !== 'first') data.garden = { since: plantedAt };
            saved = ST.addRv(data);
            if (!isFirstStage) {
              const first = ST.addEntry(saved.id, 'visit', Object.assign({ text, campaignId: tagged ? tagged.id : null, plan: !!data.whatsNext }, newTopic ? { topic: newTopic } : {}));
              const initialId = (S.settings.stages.filter((x) => !x.closed)[1] || {}).id;
              if (data.stage !== initialId) ST.updateRv(saved.id, { garden: { since: first.at } });
            }
            fromNote.forEach((v) => ST.addEntry(saved.id, v.type, { text: v.text, imported: true }, v.at));
            const open = [{ label: 'Open', fn: () => { location.hash = '#/rv/' + saved.id; } }];
            if (isFirstStage && typed) {
              // a Potential with visit notes: recorded as Record a visit would, so the first conversation grows it
              close();
              const res = ST.logVisit(saved.id, { text: typed, campaignId: tagged ? tagged.id : null, plan: !!data.whatsNext, next: nextDraft || undefined });
              if (opts.onSaved) opts.onSaved(ST.rvById(saved.id));
              afterVisit(saved.id, res, 'Added ' + saved.name, open);
              return;
            }
            toast('Added ' + saved.name, { actions: open });
          } else {
            saved = ST.updateRv(rv.id, data);
            if (!isClosed && f.stage.value !== rv.stage && f.stage.value !== '__archive') ST.setStage(rv.id, f.stage.value);
          }
          close();
          if (opts.onSaved) opts.onSaved(saved);
          if (existing && f.stage.value === '__archive') archiveFlow(rv.id);
        },
      },
        tagList, pubList,
        fillBox,
        field('Name', f.name),
        field('Address', f.address),
        geoRow,
        field(lbl('neighborhood'), f.neighborhood.el),
        // v2.61.2: the visit notes are always the first visit in History (Potential or RV), with Clean up
        isNew ? field('Visit notes', f.visit) : null,
        isNew ? cleanupRow(f.visit, f.whatsNext) : null,
        // v2.58: no topic picking here (the note says what was talked about)
        fillVisits,
        // v2.49: no Clean up here (Mark); a quick Potential / RV choice instead of opening More details for the stage
        isNew && quickStage ? field('Stage', quickStage.el) : null,
        isNew ? nextField : null,
        isNew ? (() => { const r = cleanupRow(f.whatsNext, null); if (r) r.classList.add('nexttools'); return r; })() : null,
        isNew ? nextVisitField : null,
        moreBtn,
        more,
        isNew ? h('div', { class: 'hhfield' }, field('Household notes', f.notes), cleanupRow(f.notes, null)) : null,
        h('div', { class: 'actions' },
          h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
          h('button', { class: 'btn primary', type: 'submit' }, draft ? 'Done' : isNew ? 'Add' : 'Save')));
      if (fillBox) paintFill();
      function apply(c) {
        filled = c;
        f.name.value = c.name; f.address.value = c.address || f.address.value; f.phone.value = c.phone || '';
        f.notes.value = c.notes || ''; f.whatsNext.value = c.discussNext || '';
        if (c.study) { const st = [...f.stage.options].find((o) => L.isStudyStage(S.settings, o.value)); if (st) { f.stage.value = st.value; syncStudy(); if (quickStage) quickStage.paint(); } }
        more.hidden = false; if (moreBtn) moreBtn.hidden = true;
        fillBox.replaceChildren(h('div', { class: 'fillnote' }, 'Filled from your note. Check it, then Add.'));
        fillBox.className = 'fillbox done';
        fillVisits.replaceChildren(...[visitsBox(c.visits, c.nextVisit, 'From the note, added when you add')].filter(Boolean));
      }
      async function run(btn, getInput) {
        const N = RV.notesImport;
        const btns = fillBox.querySelectorAll('button');
        let input;
        try { input = await getInput(); } catch (e) { input = null; }
        if (!input) return;
        btns.forEach((b) => { b.disabled = true; });
        const label = btn.lastChild.textContent;
        btn.lastChild.textContent = 'Finding details…';
        try {
          const raw = input.shots ? await RV.ai.readNotes(null, null, input.shots) : await RV.ai.readNotes([{ id: 'n1', title: '', date: new Date().toISOString().slice(0, 10), text: input.text }]);
          const list = N.cleanContacts(raw);
          if (!form.isConnected) return;
          if (!list.length) { toast('No contact found in that note.'); return; }
          if (list.length === 1) { apply(list[0]); return; }
          const ok = await confirmDialog({ title: 'This note has ' + list.length + ' people', message: 'Check them all on one list and choose who to add.', confirmText: 'See all ' + list.length });
          if (ok && RV.notesReview) { close(); RV.notesReview.show(list); }
        } catch (e) {
          toast(RV.ai.AiError && e instanceof RV.ai.AiError ? e.message : 'Could not read that note.', { seconds: 5 });
        } finally {
          if (form.isConnected && !filled) { btns.forEach((b) => { b.disabled = false; }); btn.lastChild.textContent = label; }
        }
      }
      function paintFill(showPaste) {
        const N = RV.notesImport;
        const pasteBtn = h('button', { class: 'fillchip', type: 'button' }, icon('clipboard', 16), h('span', null, 'Paste'));
        const shotBtn = h('button', { class: 'fillchip', type: 'button' }, icon('image', 16), h('span', null, 'Screenshots'));
        const box = h('textarea', { placeholder: 'Paste the note here', style: { minHeight: '88px' } });
        pasteBtn.addEventListener('click', () => run(pasteBtn, async () => {
          if (showPaste) { const t = box.value.trim(); if (!t) { box.focus(); return null; } return { text: t }; }
          const t = await N.readClipboard();
          if (t && t.trim()) return { text: t.trim() };
          paintFill(true);
          return null;
        }));
        shotBtn.addEventListener('click', () => run(shotBtn, async () => {
          const files = await N.pickImages();
          const shots = await N.prepShots(files.slice(0, 4));
          if (files.length > 4) toast('The first 4 screenshots are used here. For more, use Import from a notes app.', { seconds: 5 });
          return shots.length ? { shots } : null;
        }));
        fillBox.replaceChildren(...[
          h('div', { class: 'fillhd' }, icon('sparkle', 18), 'Fill from a note'),
          showPaste ? box : null,
          h('div', { class: 'fillrow' }, pasteBtn, shotBtn)].filter(Boolean));
        if (showPaste) { pasteBtn.lastChild.textContent = 'Fill'; box.focus(); }
      }
      return form;
    });
  }

  // Older name for the same form.
  const quickAdd = (opts) => rvForm(null, opts);

  // v2.28: tap the address on a record to fix it (address and area); directions stay on their own button
  function addressSheet(rvId) {
    const rv = ST.rvById(rvId);
    if (!rv) return;
    const addr = h('input', { type: 'text', value: rv.address || '', autocomplete: 'off', placeholder: 'Street address', 'data-autofocus': '' });
    const area = areaPicker(rv.neighborhood || '');
    sheet(rv.address ? 'Address' : 'Add address', (close) => h('form', { onsubmit: (e) => {
      e.preventDefault();
      const before = { address: rv.address || '', neighborhood: rv.neighborhood || '' };
      const next = { address: addr.value.trim(), neighborhood: area.get() };
      close();
      if (next.address === before.address && next.neighborhood === before.neighborhood) return;
      ST.updateRv(rvId, next);
      toast('Address saved', { seconds: 4, actions: [{ label: 'Undo', fn: () => ST.updateRv(rvId, before) }] });
    } },
      field('Address', addr),
      field(lbl('neighborhood'), area.el),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
        h('button', { class: 'btn primary', type: 'submit' }, 'Save'))));
  }

  // ---------- record visit ----------
  function presetDates(input) {
    const mk = (label, days) =>
      h('button', { type: 'button', class: 'chip', onclick: () => { input.value = U.toDateStr(U.addDays(new Date(), days)); } }, label);
    return h('div', { class: 'chips', style: { marginTop: '6px' } }, mk('+1 week', 7), mk('+2 weeks', 14), mk('+1 month', 30), mk('+3 months', 90),
      h('button', { type: 'button', class: 'chip', onclick: () => { input.value = ''; } }, 'Clear'));
  }

  // After a save: the growth moment when the plant grew, else a little water bounce on the record screen.
  async function afterVisit(rvId, res, msg, actions) {
    const G = RV.garden, P = RV.plant;
    const on = S.settings.garden !== false && G && P;
    if (on && res.revealed) {
      // the reveal: from the sprout (or the plant as it looked before) to its kind, named once
      const it = ST.itemFor(rvId);
      const care = it ? G.forItem(it, S.settings, new Date()).care : 4;
      const rv = ST.rvById(rvId);
      await P.reveal(res.revealed.fromForm || res.revealed.toForm, res.revealed.toForm, care || 4, res.revealed.kind, rvId, rv ? rv.name : '',
        res.revived ? res.revived.from : 0);
      if (RV.screens.playFill && res.revealed.fromForm) RV.screens.playFill(rvId, res.revealed.fromForm, res.revealed.toForm);
    } else if (on && res.grew) {
      const name = G.growthName(S.settings, res.grew.from, res.grew.to);
      const it = ST.itemFor(rvId);
      const care = it ? G.forItem(it, S.settings, new Date()).care : 4;
      const fromF = G.formOf(S.settings, res.grew.from), toF = G.formOf(S.settings, res.grew.to);
      const rv = ST.rvById(rvId), kind = rv && rv.kind;
      // v2.38: growing into a study tree gets the evolution-style moment; other growth stays the short one
      if (toF === 5 && P.evolve) await P.evolve(fromF, toF, care || 4, { kind, fromKind: kind, line: name, sub: rv ? rv.name : '', vid: rvId });
      else await P.grow(fromF, toF, care || 4, name, rvId);
      if (RV.screens.playFill) RV.screens.playFill(rvId, fromF, toF); // v2.46: the next pot on the path fills in
    } else if (on && res.revived) {
      const it = ST.itemFor(rvId);
      const care = it ? G.forItem(it, S.settings, new Date()).care : 4;
      await P.revive(res.revived.form, res.revived.from, care || 4, rvId);
    } else if (on) P.pendingWater = rvId;
    toast(msg, { seconds: 4, actions: actions || [{ label: 'Undo', fn: res.undo }] });
  }

  function visitDialog(rvId, opts) {
    const rv = ST.rvById(rvId);
    if (!rv) return;
    if (L.isDNC(S.settings, rv)) { toast('This record is marked Do not call.'); return; }
    const studyStage = L.isStudyStage(S.settings, rv.stage);
    // "Study session" swaps in Publication, Covered today and Start next time; on by default in the study stage
    // v2.37: also on for anyone who has had a study session (they are on the study track)
    const hasStudied = (ST.itemFor(rvId) ? ST.itemFor(rvId).entries : []).some((e) => !e.deletedAt && e.type === 'visit' && (e.study === true || e.progress || e.nextStart));
    let study = opts && typeof opts.study === 'boolean' ? opts.study : studyStage || hasStudied;
    const text = h('textarea', { placeholder: 'What did you discuss?', style: { minHeight: '120px' } });
    // Tapping or typing in the note opens a full-screen writing view; "Show other fields" returns.
    const grow = () => { if (text.closest('.writing')) { text.style.height = ''; return; } text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight + 4, Math.round(window.innerHeight * 0.5)) + 'px'; };
    const writing = () => { const sh = text.closest('.sheet'); if (sh) { sh.classList.add('writing'); text.style.height = ''; } };
    text.addEventListener('pointerdown', writing);
    text.addEventListener('input', () => { writing(); grow(); });
    text.addEventListener('cleaned', grow);
    const pub = h('input', { type: 'text', value: rv.publication || '', list: 'pub-list-v', autocomplete: 'off', placeholder: 'Publication' });
    // study: what was covered today (starts as what was planned) and where to start next time (suggested, editable)
    const prog = h('input', { type: 'text', autocomplete: 'off', value: rv.nextStart || '', placeholder: rv.progress ? 'Last time: ' + rv.progress : 'e.g. Lesson 3' });
    const nextStart = h('input', { type: 'text', autocomplete: 'off', value: L.suggestNext(rv.nextStart || ''), placeholder: 'e.g. Lesson 4' });
    let nextTouched = false;
    nextStart.addEventListener('input', () => { nextTouched = true; });
    prog.addEventListener('input', () => { if (!nextTouched) nextStart.value = L.suggestNext(prog.value); });
    const pubList = h('datalist', { id: 'pub-list-v' }, ST.publications().map((n) => h('option', { value: n })));
    const when = h('input', { type: 'datetime-local', value: UI.dateTimeLocal((opts && opts.at) || new Date().toISOString()) }); // v2.59: a past day from the Calendar
    // the stage is left alone unless changed here; the garden grows it on its own
    const sc = stageChoices(rv.stage);
    const stage = select(sc.options, sc.value);
    const tags = h('input', { type: 'text', placeholder: 'Tags', list: 'tag-list-v' });
    const tagList = h('datalist', { id: 'tag-list-v' }, ST.allTags().map((t) => h('option', { value: t })));
    // v2.51: the field starts empty with last time's plan shown faintly inside it; only what is written here (or a
    // topic's linking question picked) counts as a plan. Left empty, last time's plan stays on the record.
    const whatsNext = h('textarea', { value: '', 'aria-label': 'Discuss next time', placeholder: rv.whatsNext ? 'Last time: ' + rv.whatsNext : 'Discuss next time', style: { minHeight: '60px' } });
    // v2.57: the next visit (date, time, reminder, repeat). One still ahead is kept; one that repeats asks first.
    const today0 = U.toDateStr(new Date());
    let next = rv.snoozedUntil && rv.snoozedUntil > today0 ? { date: rv.snoozedUntil, time: rv.nextTime || null, remind: rv.nextRemind || 'morning', repeat: rv.nextRepeat || null } : null;
    const nextField = RV.next.field(rvId, next, (v) => { next = v; if (askBox) askBox.hidden = true; }, 'Next visit');
    const fol = !next ? RV.next.following(rv) : null;
    const askWord = { w1: 'Same time next week?', w2: 'Same time in two weeks?', m1: 'Same time next month?' }[rv.nextRepeat];
    const folDraft = fol ? { date: fol, time: rv.nextTime || null, remind: rv.nextRemind || 'morning', repeat: rv.nextRepeat } : null;
    const askBox = fol ? h('div', { class: 'nvask' },
      h('div', null, askWord), h('b', null, RV.next.whenText(fol, rv.nextTime)),
      h('div', { class: 'nvaskb' },
        h('button', { type: 'button', class: 'btn primary sm', onclick: () => { next = folDraft; nextField.set(next); askBox.hidden = true; } }, 'Yes'),
        h('button', { type: 'button', class: 'btn sm', onclick: () => RV.next.sheet(rvId, { draft: folDraft, onDone: (v) => { next = v; nextField.set(v); askBox.hidden = true; } }) }, 'Pick another'),
        h('button', { type: 'button', class: 'btn sm quiet', onclick: () => { askBox.hidden = true; } }, 'Not now'))) : null;
    const camp = ST.activeCampaign();
    const campOn = h('input', { type: 'checkbox', checked: true });
    let pickedTopic = null;
    const stageNote = h('div', { class: 'progress-note' });
    const updateNote = () => {
      const cur = L.shownName(S.settings, rv.stage), to = L.shownName(S.settings, stage.value);
      stageNote.textContent = stage.value === rv.stage ? 'Stays ' + (cur === lbl('rv') ? 'an ' + cur : 'in ' + cur) : 'Will move from ' + cur + ' to ' + to;
    };
    stage.addEventListener('change', updateNote);
    updateNote();

    const studyBox = h('div', null,
      field('Publication', pub),
      h('div', { class: 'two' }, field('Covered today', prog), field('Start next time', nextStart)));
    // v2.67: for the first few visits recorded, a line on what Clean up does and what a plan is for
    const early = ST.items().reduce((n, it) => n + it.entries.filter((e) => !e.deletedAt && e.type === 'visit' && !e.imported).length, 0) < 3;
    const noteBox = h('div', { class: 'field note-field' }, text,
      h('div', { class: 'note-tools' },
        early && RV.ai && RV.ai.available && RV.ai.available() ? h('span', { class: 'nthint' }, 'Clean up fixes dictation slips and copies what to bring up next time below.') : null,
        cleanupButton(text, () => (study ? null : whatsNext), (av) => {
          const cur = ST.rvById(rvId); if (!cur) return;
          const patch = {};
          if (av.days.length) patch.bestDays = Array.from(new Set(L.bestDaysOf(cur).concat(av.days))).sort((a, b) => a - b);
          if (!cur.bestNote) patch.bestNote = av.phrase;
          ST.updateRv(rvId, patch);
        }),
        h('button', { class: 'link show-fields', type: 'button', onclick: (e) => { const sh = e.target.closest('.sheet'); if (sh) sh.classList.remove('writing'); } }, 'Show other fields')));
    // v2.58: no topic chips when recording a visit
    const nextBox = h('div', null, field('Discuss next time', whatsNext), early ? h('p', { class: 'nthint' }, 'A plan for next time makes their plant thrive.') : null); // v2.51: no game words in the sheet
    const campBox = camp ? h('label', { class: 'check', style: { marginBottom: '8px' } }, campOn, 'Part of the ' + camp.title + ' campaign') : null;
    // no study session for Potential (no real conversation yet)
    const isFirst = (S.settings.stages.find((x) => !x.closed) || {}).id === rv.stage;
    if (isFirst) study = false;
    const studySw = isFirst ? null : h('div', { class: 'switchrow', style: { marginBottom: '8px' } }, h('div', { class: 'grow' }, 'Study session'),
      UI.toggle(study, (v) => { study = v; paint(); }, 'Study session'));
    const title = h('span');
    const saveBtn = h('button', { class: 'btn primary', type: 'submit' });
    function paint() {
      const show = (el, on) => { if (el) el.hidden = !on; };
      // the publication is asked for only when none is set yet
      show(studyBox, study);
      show(studyBox.firstChild, study && !rv.publication);
      show(nextBox, !study); show(campBox, !study);
      // v2.36.2: a study note gets the same full-screen writing and Clean up as a visit note (Clean up only
      // proofreads it: a study has Start next time, not Discuss next time)
      text.placeholder = study ? 'What did you talk about?' : 'What did you discuss?';
      text.style.minHeight = '120px';
      title.textContent = (study ? lbl('logStudy') : lbl('recordVisit')) + ': ' + rv.name;
      nextField.firstChild.textContent = study ? 'Next study' : 'Next visit';
      saveBtn.textContent = study ? 'Save study' : 'Save visit';
      (study ? prog : text).setAttribute('data-autofocus', '');
      (study ? text : prog).removeAttribute('data-autofocus');
    }
    paint();

    sheet(title.textContent, (close) => {
      const form = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          const d = UI.parseLocalDT(when.value);
          const res = ST.logVisit(rvId, {
            text: text.value,
            whatsNext: study || !whatsNext.value.trim() ? undefined : whatsNext.value,
            plan: study ? undefined : !!whatsNext.value.trim(),
            topic: undefined,
            campaignId: !study && camp && campOn.checked ? camp.id : null,
            study: study || undefined,
            publication: study ? pub.value : undefined,
            progress: study ? prog.value : undefined,
            nextStart: study ? nextStart.value : undefined,
            next: next,
            stage: undefined,
            at: d ? d.toISOString() : undefined,
          });
          close();
          afterVisit(rvId, res, study ? 'Study saved' : 'Visit saved');
        },
      },
        tagList, pubList,
        studySw,
        studyBox,
        noteBox,
        nextBox,
        askBox,
        nextField,
        campBox,
        // v2.58: no topic, stage menu or tags here; only the time, for a visit recorded later
        h('details', { class: 'more', style: { marginTop: '12px' } },
          h('summary', null, icon('down', 18), 'Recorded later? Change the time'),
          field('When', when)),
        h('div', { class: 'actions' },
          h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
          saveBtn));
      // keep the sheet title in step with the switch
      setTimeout(() => { const t = form.closest('.sheet') && form.closest('.sheet').querySelector('h2, .sheet-title'); if (t) { t.textContent = ''; t.appendChild(title); } }, 0);
      return form;
    });
  }

  // ---------- stage, archive, restore, snooze, schedule ----------
  async function stageFlow(rvId) {
    const rv = ST.rvById(rvId);
    if (!rv) return;
    const closedStage = S.settings.stages.find((s) => s.closed);
    const sc = stageChoices(rv.stage);
    const opts = sc.options.slice();
    if (closedStage && !L.isClosed(S.settings, rv)) opts.push({ value: closedStage.id, label: lbl('archive') + '…', sub: 'Choose a reason' });
    const choice = await pick('Move to stage', opts, sc.value);
    if (choice === undefined || choice === rv.stage) return;
    if (closedStage && choice === closedStage.id) return archiveFlow(rvId);
    const res = ST.setStage(rvId, choice);
    if (res) toast('Moved to ' + L.shownName(S.settings, choice), { seconds: 4, actions: [{ label: 'Undo', fn: res.undo }] });
  }

  async function archiveFlow(rvId) {
    const rv = ST.rvById(rvId);
    if (!rv) return;
    const closedStage = S.settings.stages.find((s) => s.closed);
    if (!closedStage) return;
    const reason = await pick('Archive ' + rv.name + ': why?',
      S.settings.archiveReasons.map((r) => ({
        value: r.id, label: r.name,
        sub: r.dnc ? 'Blocks visits and warns about duplicates' : r.restorable ? 'Can be restored later' : 'Cannot be restored',
      })));
    if (!reason) return;
    const r = L.reasonOf(S.settings, reason);
    if (r && !r.restorable) {
      const ok = await confirmDialog({ title: 'Archive as "' + r.name + '"?', message: 'This record cannot be restored afterwards.', confirmText: 'Archive', danger: true });
      if (!ok) return;
    }
    const res = ST.setStage(rvId, closedStage.id, { reason });
    if (res) toast('Archived: ' + (r ? r.name : ''), { seconds: 4, actions: [{ label: 'Undo', fn: res.undo }] });
  }

  // v2.55: swiping a contact. Archive happens at once (reason Other; the ⋯ menu's Archive… still asks for a reason),
  // with Undo. Delete always asks first, offering Archive instead.
  function quickArchive(rvId) {
    const rv = ST.rvById(rvId), closed = S.settings.stages.find((x) => x.closed);
    if (!rv || !closed || L.isClosed(S.settings, rv)) return;
    const rs = S.settings.archiveReasons;
    const reason = (rs.find((r) => r.id === 'other' && r.restorable) || rs.find((r) => r.restorable && !r.dnc && r.id !== 'handed') || {}).id;
    const res = ST.setStage(rvId, closed.id, { reason });
    if (res) toast(rv.name + ' archived', { seconds: 5, actions: [{ label: 'Undo', fn: res.undo }] });
  }
  function quickDelete(rvId) {
    const rv = ST.rvById(rvId);
    if (!rv) return;
    const isClosed = L.isClosed(S.settings, rv);
    sheet('Delete ' + rv.name + '?', (close) => h('div', { class: 'delask' },
      h('p', { class: 'muted', style: { marginTop: 0 } }, isClosed ? 'Their visits and notes go too.' : 'Their visits and notes go too. To keep them out of the way instead, archive them.'),
      h('button', { class: 'btn danger block', type: 'button', 'data-autofocus': true, onclick: () => {
        close();
        const snap = JSON.parse(JSON.stringify(rv));
        ST.deleteRv(rvId);
        toast(rv.name + ' deleted', { seconds: 5, actions: [{ label: 'Undo', fn: () => { ST.restoreRvSnapshot(snap); ST.updateRv(rvId, { deletedAt: null }); } }] });
      } }, 'Delete'),
      isClosed ? null : h('button', { class: 'btn block', type: 'button', onclick: () => { close(); quickArchive(rvId); } }, 'Archive instead'),
      h('button', { class: 'link', type: 'button', onclick: () => close() }, 'Cancel')), { noFocus: true });
  }
  // Wraps a contact row: Archive and Delete (a long swipe archives); archived contacts get Restore and Delete.
  function contactSwipe(rv, face) {
    if (!RV.swipe || !rv) return face;
    const closed = L.isClosed(S.settings, rv);
    const reason = closed ? L.reasonOf(S.settings, rv.archiveReason) : null;
    const actions = closed
      ? [reason && reason.restorable ? { label: 'Restore', icon: 'undo', kind: 'quiet', fn: () => restoreFlow(rv.id) } : null,
        { label: 'Delete', icon: 'trash', kind: 'danger', fn: () => quickDelete(rv.id) }].filter(Boolean)
      : [{ label: lbl('archive'), icon: 'archive', kind: 'quiet', fn: () => quickArchive(rv.id) },
        { label: 'Delete', icon: 'trash', kind: 'danger', fn: () => quickDelete(rv.id) }];
    return RV.swipe.row(face, { actions, full: !closed });
  }

  // v2.47: hand a contact to another publisher as a small file, shared however they like; afterwards the contact is
  // archived here as Handed over (with Undo). The sender's name and a short message travel with it.
  const FROM_KEY = 'rvapp.handoffFrom';
  function handoverFlow(rvId) {
    const rv = ST.rvById(rvId), it = ST.itemFor(rvId);
    if (!rv || !RV.handoff) return;
    const visits = (it ? it.entries : []).filter((e) => e.type === 'visit' || e.type === 'nh' || e.type === 'note');
    const box = (on, label) => { const cb = h('input', { type: 'checkbox', checked: on }); return { cb, el: h('label', { class: 'check' }, cb, label) }; };
    const inc = {
      notes: rv.notes ? box(true, 'Household notes') : null,
      visits: visits.length ? box(true, 'Visit notes (' + visits.length + ')') : null,
      next: rv.whatsNext ? box(true, 'Discuss next time') : null,
      phone: rv.phone ? box(true, 'Phone number') : null,
    };
    let from0 = ''; try { from0 = localStorage.getItem(FROM_KEY) || ''; } catch (e) { /* ignore */ }
    const from = h('input', { type: 'text', value: from0, autocomplete: 'name', placeholder: 'So they know who it came from' });
    const msg = h('textarea', { placeholder: 'e.g. Speaks Spanish. Best after 5.', style: { minHeight: '64px' } });
    const first = String(rv.name || '').split(' ')[0];
    const archive = () => {
      const closed = S.settings.stages.find((x) => x.closed);
      if (!closed || L.isClosed(S.settings, ST.rvById(rvId))) return;
      const res = ST.setStage(rvId, closed.id, { reason: 'handed' });
      if (res) toast('Handed over. ' + rv.name + ' is archived here.', { seconds: 6, actions: [{ label: 'Undo', fn: res.undo }] });
    };
    const build = () => {
      try { localStorage.setItem(FROM_KEY, from.value.trim()); } catch (e) { /* ignore */ }
      const pick = (k) => (inc[k] ? inc[k].cb.checked : true);
      const shown = L.shownStage(S.settings, rv.stage) || {}, firstKey = (L.shownStages(S.settings)[0] || {}).key;
      const stageKey = shown.study ? 'study' : shown.key === firstKey ? 'first' : 'rv'; // generic, so it maps onto anyone's stages
      return RV.handoff.pack(rv, it ? it.entries : [], { notes: pick('notes'), visits: pick('visits'), next: pick('next'), phone: pick('phone') }, { from: from.value, message: msg.value, stageKey });
    };
    // v2.48: the message that goes with it tells the other person what to do
    const intro = () => (from.value.trim() ? from.value.trim() + ' is' : 'I\u2019m') + ' handing ' + rv.name + ' over to you in Groundwork.';
    const askArchive = async (what) => { if (await confirmDialog({ title: 'Archive ' + rv.name + '?', message: what + ' Once you\u2019ve sent it, archive ' + first + ' here as Handed over.', confirmText: 'Archive' })) archive(); };
    async function sendFile(close, data) {
      const name = RV.handoff.fileName(rv.name);
      const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
      let file = null;
      try { file = new File([blob], name, { type: 'application/json' }); } catch (e) { file = null; }
      const text = intro() + ' To add them: open Groundwork, then Menu \u203A Backup and import \u203A Import contacts \u203A From another publisher, and choose this file.';
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'Groundwork: ' + rv.name, text }); close(); archive(); }
        catch (e) { if (!e || e.name !== 'AbortError') toast('Could not share the file.'); }
        return;
      }
      // no share sheet (most computers): save the file, then ask before archiving
      const a = h('a', { href: URL.createObjectURL(blob), download: name, style: { display: 'none' } });
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      close();
      askArchive('The file is saved.');
    }
    async function sendLink(close) {
      const data = build();
      const link = await RV.handoff.toLink(data, location.origin + location.pathname);
      if (link.length > 12000) { toast('That\u2019s too much for a link, so it goes as a file.'); return sendFile(close, data); }
      const text = intro() + ' Tap the link to add them:\n' + link + '\n\nNo Groundwork yet? The link opens it in your browser, where you can add it to your home screen.';
      if (navigator.share) {
        try { await navigator.share({ title: 'Groundwork: ' + rv.name, text }); close(); archive(); }
        catch (e) { if (!e || e.name !== 'AbortError') toast('Could not share the link.'); }
        return;
      }
      try { await navigator.clipboard.writeText(text); } catch (e) { toast('Could not copy the link.'); return; }
      close();
      askArchive('The link and a short message are copied. Paste them into a message to them.');
    }
    sheet('Hand over ' + rv.name, (close) => h('div', null,
      h('p', { class: 'muted', style: { marginTop: 0 } }, 'Sends ' + first + ' to another publisher as a link, by any app you like. They tap it and add ' + first + ' in Groundwork. Afterwards ' + first + ' is archived here as Handed over.'),
      field('Your name', from),
      field('A note for them (optional)', msg),
      Object.values(inc).some(Boolean) ? h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'Include'), ...Object.values(inc).filter(Boolean).map((x) => x.el)) : null,
      h('div', { class: 'muted small', style: { margin: '-2px 2px 12px' } }, 'Name, address and area always go. Anyone with the link can open it, so send it only to the person it\u2019s for.'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
        h('button', { class: 'btn primary hosend', type: 'button', onclick: () => sendLink(close) }, icon('share', 18), 'Send link')),
      h('button', { class: 'link-quiet hofile', type: 'button', onclick: () => sendFile(close, build()) }, 'Send as a file instead')));
  }

  async function restoreFlow(rvId) {
    const rv = ST.rvById(rvId);
    if (!rv) return;
    const reason = L.reasonOf(S.settings, rv.archiveReason);
    if (reason && !reason.restorable) { toast('Records archived as "' + reason.name + '" cannot be restored.'); return; }
    const def = rv.prevStage && activeStages().some((s) => s.id === rv.prevStage) ? rv.prevStage : (S.settings.stages.find((s) => s.id === 'return') || activeStages()[0]).id;
    const choice = await pick('Restore to which stage?', stageChoices(def).options, stageChoices(def).value);
    if (!choice) return;
    const res = ST.setStage(rvId, choice, { text: 'Restored' });
    if (res) toast('Restored to ' + L.shownName(S.settings, choice), { seconds: 4, actions: [{ label: 'Undo', fn: res.undo }] });
  }

  // v2.57: the next visit sheet (was Follow up on <date>)
  function snoozeSheet(rvId) { RV.next.sheet(rvId); }

  // quick edit of what they are studying and where they are
  // Tapping the Studying block only sets where to start next time; the publication is changed in Edit.
  function studyEdit(rvId, focus) {
    const rv = ST.rvById(rvId);
    if (!rv) return;
    // the publication and where to start next time are separate fields (a publication typed here was
    // being saved as Start next time when none was set)
    // the field you tapped gets the cursor: the publication line opens Publication, the Next line Start next time
    const toPub = focus ? focus === 'pub' : !rv.publication;
    const pub = h('input', { type: 'text', value: rv.publication || '', list: 'pub-list-s', autocomplete: 'off', placeholder: 'e.g. Enjoy Life Forever', 'data-autofocus': toPub ? 'tap' : null });
    const pubList = h('datalist', { id: 'pub-list-s' }, ST.publications().map((n) => h('option', { value: n })));
    const nxt = h('input', { type: 'text', value: rv.nextStart || '', autocomplete: 'off', placeholder: 'e.g. Lesson 4', 'data-autofocus': toPub ? null : 'tap' });
    sheet('Studying', (close) =>
      h('form', { onsubmit: (e) => { e.preventDefault(); ST.updateRv(rvId, { publication: pub.value.trim(), nextStart: nxt.value.trim() }); close(); } },
        pubList,
        field('Publication', pub),
        field('Start next time', nxt),
        h('div', { class: 'actions' },
          h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
          h('button', { class: 'btn primary', type: 'submit' }, 'Save'))));
  }

  RV.forms = { quickArchive, quickDelete, contactSwipe, handoverFlow, importStageOptions, addressSheet, afterVisit, cleanupButton, cleanupRow, areaPicker, studyEdit, rvForm, quickAdd, visitDialog, stageFlow, archiveFlow, restoreFlow, snoozeSheet, select, stageOptions };
})(window);
