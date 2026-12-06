(() => {
  const hostname = location.hostname.toLowerCase().replace(/\.$/, '');
  const blocked = ['point2.cloud', 'duclinh.net'].some(domain =>
    hostname.endsWith('.' + domain)
  );
  const warningPath = '/hostname-warning.html';

  if (location.pathname === warningPath) {
    if (blocked) {
      document.addEventListener('DOMContentLoaded', () => {
        document.body.hidden = false;
      });
    } else {
      location.replace('/');
    }
  } else if (blocked) {
    location.replace(warningPath);
  }
})();
