export function createAlgorithmLabels({ appStore, getModal, onChange }) {
  function getAlgCustomLabel(caseObj, algObj) {
    if (!caseObj || !algObj) return "";
    const cleanId = String(caseObj.id || "").replace(/^ortega-pbl-/, "");
    const pblCustom = appStore.state.pblSettings?.[caseObj.id]?.customLabels?.[algObj.id]
      || appStore.state.pblSettings?.[cleanId]?.customLabels?.[algObj.id];
    if (pblCustom) return pblCustom;
    const key = `${caseObj.id}:${algObj.id}`;
    if (appStore.state.customCllLabels?.[key]) return appStore.state.customCllLabels[key];
    if (caseObj.algs?.[0]?.id === algObj.id && appStore.state.customCllLabels?.[caseObj.id]) {
      return appStore.state.customCllLabels[caseObj.id];
    }
    return "";
  }

  function openAlgCustomLabelEditor(caseObj, algObj) {
    const customLabelModal = getModal();
    if (!caseObj || !algObj || !customLabelModal) return;
    const isPbl = String(caseObj.id || "").startsWith("ortega-pbl-");
    const cleanId = String(caseObj.id || "").replace(/^ortega-pbl-/, "");
    const key = `${caseObj.id}:${algObj.id}`;
    const isFirst = caseObj.algs?.[0]?.id === algObj.id;

    customLabelModal.open({
      id: caseObj.id,
      defaultLabel: algObj.note || algObj.label || "",
      rawAlg: algObj.alg || "",
      currentLabel: getAlgCustomLabel(caseObj, algObj) || algObj.note || "",
      onSave: (val) => {
        if (isPbl) {
          const entry = appStore.state.pblSettings[caseObj.id] || (appStore.state.pblSettings[caseObj.id] = {});
          if (!entry.customLabels) entry.customLabels = {};
          if (val) entry.customLabels[algObj.id] = val;
          else delete entry.customLabels[algObj.id];
          appStore.savePblSettings();
        } else {
          if (val) {
            appStore.state.customCllLabels[key] = val;
            if (isFirst) appStore.state.customCllLabels[caseObj.id] = val;
          } else {
            delete appStore.state.customCllLabels[key];
            if (isFirst) delete appStore.state.customCllLabels[caseObj.id];
          }
          appStore.saveCustomCllLabels();
        }
        onChange();
      },
      onReset: () => {
        if (isPbl) {
          if (appStore.state.pblSettings?.[caseObj.id]?.customLabels) {
            delete appStore.state.pblSettings[caseObj.id].customLabels[algObj.id];
          }
          if (appStore.state.pblSettings?.[cleanId]?.customLabels) {
            delete appStore.state.pblSettings[cleanId].customLabels[algObj.id];
          }
          appStore.savePblSettings();
        } else {
          delete appStore.state.customCllLabels[key];
          if (isFirst) delete appStore.state.customCllLabels[caseObj.id];
          appStore.saveCustomCllLabels();
        }
        onChange();
      }
    });
  }

  return { getAlgCustomLabel, openAlgCustomLabelEditor };
}
