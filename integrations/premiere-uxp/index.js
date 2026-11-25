// Official Adobe Premiere Pro UXP Panel Starter (based on Apache-2.0 AdobeDocs/uxp-premiere-pro-samples)
// Imports Bang On Studio review comments directly onto the active sequence timeline as color-coded markers.

const logEl = document.getElementById('log');
function log(msg) {
  logEl.textContent = `[${new Date().toLocaleTimeString()}] ${msg}\n` + logEl.textContent;
}

document.getElementById('inspectSeq').addEventListener('click', async () => {
  try {
    const ppro = require('premierepro');
    const project = await ppro.Project.getActiveProject();
    if (!project) return log('No active Premiere Pro project open.');
    const seq = await project.getActiveSequence();
    if (!seq) return log('No active sequence selected.');
    log(`Active sequence: ${seq.name}`);
  } catch (err) {
    log(`Error inspecting sequence: ${err.message}`);
  }
});

document.getElementById('syncMarkers').addEventListener('click', async () => {
  const apiUrl = document.getElementById('apiUrl').value.trim().replace(/\/$/, '');
  const token = document.getElementById('token').value.trim();
  const versionId = document.getElementById('versionId').value.trim();
  if (!token || !versionId) return log('Provide both Bearer Token and Video Version ID.');

  try {
    const resp = await fetch(`${apiUrl}/api/versions/${encodeURIComponent(versionId)}/premiere-markers`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    const ppro = require('premierepro');
    const project = await ppro.Project.getActiveProject();
    const seq = project ? await project.getActiveSequence() : null;
    if (!seq) return log('Open a Premiere Pro sequence before syncing markers.');

    const markers = await ppro.Markers.getMarkers(seq);
    let created = 0;
    await project.lockedAccess(() => {
      project.executeTransaction((compound) => {
        for (const m of data.markers || []) {
          const start = ppro.TickTime.createWithSeconds(m.startSeconds);
          const dur = ppro.TickTime.createWithSeconds(m.durationSeconds || 0);
          const action = markers.createAddMarkerAction(m.name, ppro.Marker.MARKER_TYPE_COMMENT, start, dur, m.comment);
          compound.addAction(action);
          created++;
        }
      }, 'Sync Bang On Review Markers');
    });
    log(`Imported ${created} review markers from V${data.versionNumber} onto "${seq.name}".`);
  } catch (err) {
    log(`Sync failed: ${err.message}`);
  }
});
