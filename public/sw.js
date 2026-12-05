// Turn notifications for online leagues. Pushes arrive without a payload; the worker asks the
// server which leagues are waiting on this player and shows that (lib/notify-api.mjs).
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let items = [];
      try {
        const r = await fetch('/api/notify/turns', { credentials: 'include' });
        if (r.ok) items = (await r.json()).items || [];
      } catch {
        // offline: fall back to a plain notice
      }
      const first = items[0];
      const title = !first
        ? 'Your league is waiting on you'
        : first.id === 'invite'
          ? first.name + ' ' + first.step
          : first.live
            ? first.name + ': game time'
            : first.name + ': your turn';
      const body = first?.id === 'invite'
        ? 'Tap to join.'
        : first
        ? (first.step || 'A new step is open') +
          (items.length > 1 ? ' · ' + (items.length - 1) + ' more league(s) waiting' : '')
        : 'Open CFB Dynasty to ready up.';
      await self.registration.showNotification(title, {
        body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: first ? 'league-' + first.id : 'league',
        data: { url: first ? first.url || '/league/' + first.id : '/leagues' },
      });
    })(),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/leagues';
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const tab = open.find((c) => new URL(c.url).pathname === url);
      if (tab) return tab.focus();
      return self.clients.openWindow(url);
    })(),
  );
});
