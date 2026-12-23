var path = require('path')

var ROOT = path.join(__dirname, '..')

module.exports = {
  ROOT,
  SETTINGS_PATH: path.join(ROOT, 'data', 'settings', 'settings.json'),
  UPCOMMING_PLANS_DIR: path.join(ROOT, 'data', 'upcomming-plans')
}
