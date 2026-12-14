import { smartCube } from "../../smartCube.js";
import { ganTimer } from "../../ganTimer.js";
import { stackmatTimer } from "../../stackmatTimer.js";
import { getEffectiveSessionTimingMode } from "../../state/sessionStore.js";
import { sessionInput } from "../../services/solveIdentity.js";

// Keep connection state separate from what the active session listens to.
// Older sessions follow connected devices until the user chooses a setup.
export function usesSmartCube(session) {
  return smartCube.getStatus().connected && sessionInput(session)?.cube !== "plain";
}

export function getSessionDevices(session) {
  const cubeConnected = smartCube.getStatus().connected;
  const timerConnected = ganTimer.isConnected() || stackmatTimer.isConnected();
  const timing = getEffectiveSessionTimingMode(session, cubeConnected);
  const selected = sessionInput(session);
  const cube = selected?.cube || (timing === "cube" || cubeConnected ? "smart" : "plain");
  const timer = selected?.timer || (timing === "cube" ? "auto" : timerConnected ? "hardware" : "space");
  const missingCube = cube === "smart" && !cubeConnected;
  const missingTimer = timer === "hardware" && !timerConnected;
  let missing = "";
  if (missingCube && missingTimer) missing = "Connect your smart cube and timer in Devices.";
  else if (missingCube) missing = "Connect your smart cube in Devices.";
  else if (missingTimer) missing = "Connect your smart timer in Devices.";
  return { cube, timer, timing, missing, selected };
}
