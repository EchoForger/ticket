const root = document.getElementById('movie-cloud') ?? document.getElementById('account');
const list = document.getElementById('my-watchlist');
const rpc = async (client, method, args) => {
  const { data, error } = await client.rpc(method, args);
  if (error) throw error;
  return data;
};

function movies(client) {
  const controls = new Map();
  let signedIn = false;
  let generation = 0;
  async function refresh(entries) {
    const version = generation;
    for (let i = 0; i < entries.length; i += 50) {
      const batch = entries.slice(i, i + 50);
      try {
        const rows = await rpc(client, 'echo_movie_watchers', { p_movie_ids: batch.map(([id]) => id) });
        if (version !== generation) return;
        const byId = new Map(rows.map((row) => [row.tmdb_id, row]));
        for (const [id, control] of batch) {
          const row = byId.get(id);
          control.mine = row?.mine ?? false;
          control.watcherCount = row?.usernames.length ?? 0;
          control.label.replaceChildren();
          if (row?.usernames.length) {
            control.label.append('想看：');
            row.usernames.forEach((username, index) => {
              if (index) control.label.append('、');
              const link = document.createElement('a');
              link.href = `../user/?id=${encodeURIComponent(username)}`;
              link.textContent = username;
              control.label.append(link);
            });
          } else control.label.textContent = row ? '暂无人标记想看' : '';
          control.button.hidden = !row || !signedIn;
          control.button.textContent = control.mine ? '取消想看' : '想看';
          control.button.setAttribute('aria-pressed', String(control.mine));
        }
      } catch {
        if (version !== generation) return;
        for (const [, control] of batch) control.label.textContent = '暂时无法读取想看名单。';
      }
    }
  }

  function scan() {
    for (const [id, control] of controls) if (!control.card.isConnected) controls.delete(id);
    const added = [];
    for (const card of document.querySelectorAll('[data-local-tmdb-id], [data-watch-tmdb-id]')) {
      const id = Number(card.dataset.localTmdbId ?? card.dataset.watchTmdbId);
      if (!id || controls.has(id)) continue;
      const host = card.querySelector('.card-main') ?? card;
      const box = document.createElement('div');
      const label = document.createElement('p');
      label.className = 'hint';
      label.style.overflowWrap = 'anywhere';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ui-button';
      button.hidden = true;
      const control = { card, label, button, mine: false, watcherCount: 0 };
      controls.set(id, control);
      added.push([id, control]);
      box.append(label, button);
      host.append(box);
      button.onclick = async () => {
        const version = generation;
        button.disabled = true;
        try {
          const nextWant = !control.mine;
          await rpc(client, 'echo_set_movie_want', { p_tmdb_id: id, p_want: nextWant });
          if (version === generation) {
            await refresh([[id, control]]);
            if (!nextWant && control.watcherCount === 0) {
              const cardLink = control.card.closest('a');
              if (cardLink) cardLink.remove();
              else location.assign('../movie/');
            }
          }
        } catch {
          if (version === generation) label.textContent = '暂时无法更新想看，请重试。';
        } finally {
          button.disabled = false;
        }
      };
    }
    if (added.length) void refresh(added);
  }

  client.auth.onAuthStateChange((_event, session) => {
    signedIn = Boolean(session);
    generation++;
    for (const { button } of controls.values()) button.hidden = true;
    setTimeout(() => refresh([...controls]), 0);
  });
  const approved = document.getElementById('movie-approved') ?? document.getElementById('entity-list');
  if (approved) new MutationObserver(scan).observe(approved, { childList: true });
  scan();
}

function account(client) {
  const items = document.getElementById('my-watchlist-items');
  const more = document.getElementById('my-watchlist-more');
  const status = document.getElementById('my-watchlist-status');
  let cursor = 0;
  let user;
  let generation = 0;
  async function load(version) {
    more.disabled = true;
    try {
      const rows = await rpc(client, 'echo_my_watchlist', { p_after: cursor });
      if (version !== generation) return;
      for (const row of rows) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = `../movie/?id=${Number(row.tmdb_id)}`;
        link.textContent = row.title;
        item.append(link);
        items.append(item);
        cursor = row.tmdb_id;
      }
      more.hidden = rows.length < 50;
      status.textContent = items.childElementCount ? '' : '你还没有标记想看的影片。';
    } catch {
      if (version === generation) status.textContent = '暂时无法读取片单，请刷新后重试。';
    } finally {
      if (version === generation) more.disabled = false;
    }
  }
  more.onclick = () => load(generation);
  client.auth.onAuthStateChange((_event, session) => {
    const id = session?.user?.id ?? null;
    if (id === user) return;
    user = id;
    const version = ++generation;
    cursor = 0;
    items.replaceChildren();
    more.hidden = true;
    status.textContent = '';
    if (id) setTimeout(() => { if (version === generation) void load(version); }, 0);
  });
}

export function startWatchlist(client) {
  if (list) account(client);
  else if (root) movies(client);
}
