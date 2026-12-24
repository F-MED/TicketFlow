import { parentPort, workerData } from "node:worker_threads";
import { Store } from "../dist/server/store.js";

const { file, owner } = workerData;
const store = new Store(file);
store.request(owner, "join", { show: 1 });
parentPort.once("message", () => {
  try {
    const { hold } = store.request(owner, "select", { show: 1, token: null, seats: ["A7"] });
    parentPort.postMessage(
      store.request(owner, "checkout", { show: 1, token: hold.token, payment: "approve" }),
    );
  } catch (error) {
    parentPort.postMessage(error.status);
  } finally {
    store.db.close();
  }
});
parentPort.postMessage("ready");
