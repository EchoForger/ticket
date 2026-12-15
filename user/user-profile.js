const root = document.getElementById('public-profile');
const status = document.getElementById('public-watchlist-status');
const items = document.getElementById('public-watchlist-items');
const more = document.getElementById('public-watchlist-more');
let cursor = 0;

async function start() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/+esm');
  const client = createClient(root.dataset.url, root.dataset.key);
  const username = root.dataset.username;
  const { data: profile, error: profileError } = await client.rpc('echo_public_profile', {
    p_username: username,
  }).maybeSingle();
  if (profileError) throw profileError;
  if (!profile) {
    document.getElementById('profile-display-name').textContent = '没有找到这位用户';
    status.textContent = '这个个人主页不存在。';
    return;
  }
  document.title = `${profile.display_name} · Echo 电影资料馆`;
  document.getElementById('profile-display-name').textContent = profile.display_name;
  document.getElementById('profile-username').textContent = `@${profile.username}`;

  async function load() {
    more.disabled = true;
    try {
      const { data: rows, error } = await client.rpc('echo_user_watchlist', {
        p_username: username, p_after: cursor,
      });
      if (error) throw error;
      for (const row of rows) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        const label = document.createElement('strong');
        const action = document.createElement('span');
        link.href = `https://www.themoviedb.org/movie/${Number(row.tmdb_id)}`;
        label.textContent = row.title;
        action.textContent = '在 TMDB 查看 →';
        link.append(label, action);
        item.append(link);
        items.append(item);
        cursor = row.tmdb_id;
      }
      more.hidden = rows.length < 50;
      status.textContent = items.childElementCount ? '' : '还没有标记想看的电影。';
    } catch {
      status.textContent = '暂时无法读取片单，请稍后重试。';
    } finally {
      more.disabled = false;
    }
  }
  more.onclick = load;
  await load();
}

start().catch(() => { status.textContent = '暂时无法读取个人主页，请稍后重试。'; });
