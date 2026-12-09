import { packager } from '@electron/packager';

const paths = await packager({
  dir: '.',
  out: 'out',
  name: 'Foliora',
  platform: 'win32',
  arch: 'x64',
  asar: true,
  overwrite: true,
  ignore: (path) => path !== '' && !/^\/(?:dist(?:\/|$)|src(?:$|\/(?:main|shared)(?:\/|$))|package\.json$|LICENSE$|NOTICE\.md$|LICENSES(?:\/|$))/.test(path),
});
for (const path of paths) console.log(path);
