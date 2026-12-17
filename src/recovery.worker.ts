import { recover, type Input } from "./recovery";
self.onmessage = ({ data }: { data: Input }) => self.postMessage(recover(data));
