
    try { history.replaceState({appTab: activeTab || 'dashboard', exitGuardBase: true}, '', location.href); history.pushState({appTab: activeTab || 'dashboard', exitGuard: true}, '', location.href); } catch(e) {}
    