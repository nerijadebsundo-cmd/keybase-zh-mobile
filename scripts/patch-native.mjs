import fs from 'node:fs'
import path from 'node:path'

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, "\\'")
}

export function patchNativeResources(clientDir, nativeDict, dryRun = false) {
  const report = { android: [], ios: [] }

  // 1. Android strings.xml (both values/ and values-zh-rCN/)
  const androidResDir = path.join(clientDir, 'shared', 'android', 'app', 'src', 'main', 'res')
  if (fs.existsSync(androidResDir) && nativeDict.androidStringsXml) {
    const lines = ['<resources>']
    for (const [key, val] of Object.entries(nativeDict.androidStringsXml)) {
      lines.push(`    <string name="${key}">${escapeXml(val)}</string>`)
    }
    lines.push('</resources>', '')
    const xmlContent = lines.join('\n')

    for (const sub of ['values', 'values-zh-rCN']) {
      const targetDir = path.join(androidResDir, sub)
      const targetFile = path.join(targetDir, 'strings.xml')
      if (!dryRun) {
        fs.mkdirSync(targetDir, { recursive: true })
        fs.writeFileSync(targetFile, xmlContent, 'utf8')
      }
      report.android.push(path.relative(clientDir, targetFile))
    }
  }

  // 1b. Dummy google-services.json for releaseUnsigned & PlayPublisher CI builds if missing
  const gsTargets = [
    path.join(clientDir, 'shared', 'android', 'app', 'src', 'releaseUnsigned', 'google-services.json'),
    path.join(clientDir, 'shared', 'android', 'app', 'for-ci', 'google-services.json'),
  ]
  const dummyGs = {
    project_info: {
      project_number: '123456789012',
      project_id: 'keybase-zh-local',
      storage_bucket: 'keybase-zh-local.appspot.com',
    },
    client: [
      {
        client_info: {
          mobilesdk_app_id: '1:123456789012:android:0000000000000000',
          android_client_info: { package_name: 'io.keybase.ossifrage.unsigned' },
        },
        api_key: [{ current_key: 'AIzaSyDummyKeyForUnsignedLocalBuild000000' }],
      },
    ],
    configuration_version: '1',
  }
  for (const gsPath of gsTargets) {
    if (!fs.existsSync(gsPath)) {
      if (!dryRun) {
        fs.mkdirSync(path.dirname(gsPath), { recursive: true })
        fs.writeFileSync(gsPath, JSON.stringify(dummyGs, null, 2) + '\n', 'utf8')
      }
      report.android.push(path.relative(clientDir, gsPath) + ' (CI placeholder)')
    }
  }

  // 1c. Disable Google Play Publisher plugin in app/build.gradle for standalone APK builds
  const appGradlePath = path.join(clientDir, 'shared', 'android', 'app', 'build.gradle')
  if (fs.existsSync(appGradlePath)) {
    let gradle = fs.readFileSync(appGradlePath, 'utf8')
    const orig = gradle
    gradle = gradle.replace(/^import com\.github\.triplet\.gradle\.androidpublisher\.ResolutionStrategy\r?\n/m, '')
    gradle = gradle.replace(/^apply plugin:\s*['"]com\.github\.triplet\.play['"]\r?\n/m, '')
    gradle = gradle.replace(/\n\s*play\s*\{[\s\S]*?\n\s*\}\r?\n/m, '\n')
    if (gradle !== orig) {
      if (!dryRun) fs.writeFileSync(appGradlePath, gradle, 'utf8')
      report.android.push(path.relative(clientDir, appGradlePath) + ' (disabled play-publisher)')
    }
  }

  // 2. iOS Info.plist
  const plistPath = path.join(clientDir, 'shared', 'ios', 'Keybase', 'Info.plist')
  if (fs.existsSync(plistPath) && nativeDict.iosInfoPlist) {
    let plist = fs.readFileSync(plistPath, 'utf8')
    let changed = 0
    for (const [key, val] of Object.entries(nativeDict.iosInfoPlist)) {
      const re = new RegExp(`(<key>${key}<\\/key>\\s*<string>)([\\s\\S]*?)(<\\/string>)`)
      if (re.test(plist)) {
        const safeVal = val
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
        plist = plist.replace(re, `$1${safeVal}$3`)
        changed++
      }
    }
    if (!dryRun && changed > 0) {
      fs.writeFileSync(plistPath, plist, 'utf8')
    }
    report.ios.push(`${path.relative(clientDir, plistPath)} (${changed} keys)`)
  }

  // 2b. Enable securityAccessGroupOverride in AppDelegate.swift
  const appDelegatePath = path.join(clientDir, 'shared', 'ios', 'Keybase', 'AppDelegate.swift')
  if (fs.existsSync(appDelegatePath)) {
    const src = fs.readFileSync(appDelegatePath, 'utf8')
    const patched = src.replace(
      /let securityAccessGroupOverride\s*=\s*false/g,
      'let securityAccessGroupOverride = true'
    )
    if (patched !== src) {
      if (!dryRun) fs.writeFileSync(appDelegatePath, patched, 'utf8')
      report.ios.push(`${path.relative(clientDir, appDelegatePath)} (securityAccessGroupOverride=true)`)
    }
  }

  // 2c. Fix Go hardcoded "99229SGT5K.group.keybase" & use sandbox SecretStoreFile on Darwin/iOS to completely eliminate Keychain -34018 on sideloaded builds
  const goEnvPath = path.join(clientDir, 'go', 'libkb', 'env.go')
  if (fs.existsSync(goEnvPath)) {
    const src = fs.readFileSync(goEnvPath, 'utf8')
    const patched = src.replace(
      'return "99229SGT5K.group.keybase"',
      'return ""'
    )
    if (patched !== src) {
      if (!dryRun) fs.writeFileSync(goEnvPath, patched, 'utf8')
      report.ios.push(`${path.relative(clientDir, goEnvPath)} (cleared 99229SGT5K.group.keybase)`)
    }
  }

  const goSecretDarwinPath = path.join(clientDir, 'go', 'libkb', 'secret_store_darwin.go')
  if (fs.existsSync(goSecretDarwinPath)) {
    const src = fs.readFileSync(goSecretDarwinPath, 'utf8')
    const patched = src.replace(
      'return KeychainSecretStore{}',
      'return NewSecretStoreFile(mctx.G().Env.GetDataDir())'
    )
    if (patched !== src) {
      if (!dryRun) fs.writeFileSync(goSecretDarwinPath, patched, 'utf8')
      report.ios.push(`${path.relative(clientDir, goSecretDarwinPath)} (use sandbox SecretStoreFile)`)
    }
  }

  return report
}
