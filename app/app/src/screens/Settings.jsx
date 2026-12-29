// A2 - Settings: where the app finds the server, which language, notifications, demo data, install.
import { useState } from 'react';
import { useT } from '../i18n.js';
import { isIOS, isStandalone, useInstallPrompt } from '../install.js';
import { requestNativePermission } from '../native.js';
import { notificationSupport, requestNotificationPermission } from '../notify/permission.js';
import { getServerUrl, isNativeApp, LANGUAGES, saveSettings, testServer, useSettings } from '../settings.js';

export default function Settings() {
  const t = useT();
  const settings = useSettings();
  const [server, setServer] = useState(settings.serverUrl || getServerUrl());
  const [check, setCheck] = useState({ busy: false, text: '', ok: null });
  const [saved, setSaved] = useState(false);
  const [blocked, setBlocked] = useState(notificationSupport() === 'denied');
  const { canInstall, install } = useInstallPrompt();

  async function runTest() {
    setCheck({ busy: true, text: t('settings.testing'), ok: null });
    const result = await testServer(server);
    setCheck({ busy: false, ok: result.ok, text: result.ok ? t('settings.ok', result) : t('settings.fail', result) });
  }

  function save(event) {
    event.preventDefault();
    saveSettings({ serverUrl: server });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  async function toggleNotifications(on) {
    if (on) {
      const permission = isNativeApp() ? await requestNativePermission() : await requestNotificationPermission();
      setBlocked(permission === 'denied');
      if (permission === 'denied') on = false;
    }
    saveSettings({ notifications: on });
  }

  return (
    <form className="settings" onSubmit={save} noValidate>
      <h1>{t('settings.title')}</h1>

      <label className="field">
        <span>{t('settings.server')}</span>
        <input
          type="text"
          inputMode="url"
          autoComplete="off"
          placeholder="http://192.168.1.20:8001"
          value={server}
          onChange={(e) => setServer(e.target.value)}
        />
        <small>{t('settings.server.help')}</small>
      </label>
      <div className="row">
        <button type="button" className="btn btn-plain" disabled={check.busy || !server} onClick={runTest}>
          {t('settings.test')}
        </button>
        <button type="submit" className="btn">
          {saved ? t('settings.saved') : t('settings.save')}
        </button>
      </div>
      {check.text && (
        <p role="status" className={check.ok === false ? 'note note-bad' : 'note'}>
          {check.text}
        </p>
      )}

      <label className="field">
        <span>{t('settings.language')}</span>
        <select value={settings.language} onChange={(e) => saveSettings({ language: e.target.value })}>
          {LANGUAGES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>

      <label className="toggle">
        <input type="checkbox" checked={settings.notifications} onChange={(e) => toggleNotifications(e.target.checked)} />
        <span>
          <strong>{t('settings.notifications')}</strong>
          <small>{t('settings.notifications.help')}</small>
        </span>
      </label>
      {blocked && <p className="note note-bad">{t('settings.notifications.blocked')}</p>}

      <label className="toggle">
        <input type="checkbox" checked={settings.demoData} onChange={(e) => saveSettings({ demoData: e.target.checked })} />
        <span>
          <strong>{t('settings.demo')}</strong>
          <small>{t('settings.demo.help')}</small>
        </span>
      </label>

      {!isNativeApp() && (
        <section className="install">
          {isStandalone() ? (
            <p className="note">{t('settings.installed')}</p>
          ) : canInstall ? (
            <button type="button" className="btn btn-wide" onClick={install}>
              {t('settings.install')}
            </button>
          ) : isIOS() ? (
            <p className="note">{t('settings.install.ios')}</p>
          ) : null}
        </section>
      )}
    </form>
  );
}
