'use strict';

const fs   = require('node:fs');
const os   = require('node:os');
const path = require('node:path');
const packageConfig = require('./package.json').build;

// Resources that must ride along inside the installer so the NSIS wizard can
// deploy the PHP backend into <XAMPP>\htdocs\SmartTrack and import the schema.
const htdocsResources = [
  { from: 'api',         to: 'htdocs/SmartTrack/api',     filter: ['**/*', '!backups/**/*'] },
  { from: 'backend',     to: 'htdocs/SmartTrack/backend', filter: ['**/*', '!.env', '!storage/logs/*.log', '!storage/framework/**/*.log'] },
  { from: 'dist',        to: 'htdocs/SmartTrack/dist' },
  { from: '.htaccess',   to: 'htdocs/SmartTrack/.htaccess' },
  { from: 'smarttrack.sql', to: 'htdocs/SmartTrack/smarttrack.sql' },
];

// Bundle the XAMPP installer so first-time users can install XAMPP straight
// from the SmartTrack setup wizard. Set SMARTTRACK_BUNDLE_XAMPP=0 to skip it
// and produce a much smaller installer.
const bundleXampp = process.env.SMARTTRACK_BUNDLE_XAMPP !== '0';
const XAMPP_INSTALLER_EXE = 'xampp-windows-x64-8.3.37-0-VC16-installer.exe';
const xamppResources = bundleXampp && fs.existsSync(XAMPP_INSTALLER_EXE)
  ? [{ from: XAMPP_INSTALLER_EXE, to: 'xampp/xampp-setup.exe' }]
  : [];

module.exports = {
  ...packageConfig,
  directories: {
    ...packageConfig.directories,
    output: process.platform === 'win32'
      ? 'C:\\SmartTrack-release'
      : path.join(os.homedir(), 'SmartTrack-release'),
  },
  extraResources: [
    ...(packageConfig.extraResources || []),
    ...htdocsResources,
    ...xamppResources,
  ],
};
