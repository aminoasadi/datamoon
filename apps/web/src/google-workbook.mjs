export async function loadGoogleWorkbook(origin) {
  const privateFile = origin.kind === "private";
  const response = privateFile
    ? await fetch(`/api/guided/google-account/files/${encodeURIComponent(origin.locator)}`)
    : await fetch("/api/guided/google-sheets", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: origin.locator }),
    });
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event("datamoon:session-ended"));
    throw Object.assign(Error((await response.json()).message), { status: response.status });
  }
  return response.blob();
}
