export let api = "";
export function setSession(n?: number) {
  api = n !== undefined ? "/r/" + n : "";
}
