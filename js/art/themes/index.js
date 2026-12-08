// The list of themes. A theme's code is only fetched when it's picked, so a tab holds just the
// theme on screen; switching drops the old theme's scene and loads the new one.

const lazy = (load) => {
  let loading;
  return () => (loading ??= load());
};

export const THEMES = {
  butterfly: { id: 'butterfly', label: 'butterfly', swatch: '#4fa3ff', load: lazy(() => import('./butterfly.js').then((m) => m.butterfly)) },
  koi: { id: 'koi', label: 'koi', swatch: '#ff7a45', load: lazy(() => import('./koi.js').then((m) => m.koi)) },
  swan: { id: 'swan', label: 'swan lake', swatch: '#e6eeff', load: lazy(() => import('./swan.js').then((m) => m.swan)) },
  crab: { id: 'crab', label: 'crab beach', swatch: '#ff7a45', load: lazy(() => import('./crab.js').then((m) => m.crab)) },
};

export const DEFAULT_THEME = 'butterfly';
