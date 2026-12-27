// Web NFC bestaat alleen in Chrome op Android en zit nog niet in de TypeScript-types.
interface NdefRecord { recordType: string; data?: DataView }
interface NdefReadingEvent extends Event { serialNumber: string; message: { records: NdefRecord[] } }
interface NdefReader extends EventTarget {
  scan(o: { signal: AbortSignal }): Promise<void>;
  write(m: { records: { recordType: "url" | "empty"; data?: string }[] }, o: { overwrite: boolean; signal: AbortSignal }): Promise<void>;
}
declare global {
  interface Window { NDEFReader?: new () => NdefReader }
}

export const nfcSupported = () => "NDEFReader" in window;

export type WriteResult = "ok" | "occupied" | "cancelled";

/** Wacht op een kaartje en schrijft de link. Zonder overwrite blijft een kaartje met inhoud ongemoeid. */
export async function writeUrl(url: string, overwrite: boolean, signal: AbortSignal): Promise<WriteResult> {
  try {
    await new window.NDEFReader!().write({ records: [{ recordType: "url", data: url }] }, { overwrite, signal });
    return "ok";
  } catch (e) {
    if (signal.aborted) return "cancelled";
    const name = e instanceof DOMException ? e.name : "";
    if (name === "NotAllowedError") {
      // Chrome gebruikt deze fout voor "geen toestemming" en voor "er staat al iets op"
      const permission = await navigator.permissions.query({ name: "nfc" as PermissionName });
      if (!overwrite && permission.state === "granted") return "occupied";
      throw new Error("Chrome mag geen NFC gebruiken. Sta NFC toe bij de instellingen van deze site.");
    }
    if (name === "NotReadableError") throw new Error("NFC staat uit. Zet het aan bij de instellingen van je telefoon.");
    if (name === "NotSupportedError") throw new Error("Deze telefoon of dit kaartje werkt niet met NFC-schrijven.");
    throw new Error("Schrijven mislukte. Hou het kaartje stil tegen de achterkant en probeer het opnieuw.");
  }
}

/**
 * Maakt het kaartje leeg dat nu tegen de telefoon ligt. Stopt na twee seconden: anders zou Chrome
 * blijven wachten en het volgende kaartje wissen, dat nog niet gecontroleerd is.
 */
export async function wipeTag(): Promise<boolean> {
  try {
    await new window.NDEFReader!().write({ records: [{ recordType: "empty" }] }, { overwrite: true, signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

export interface TagInfo { serial: string; url: string | null; empty: boolean }

export async function nfcAllowed(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: "nfc" as PermissionName })).state === "granted";
  } catch {
    return false;
  }
}

/** Leest kaartjes tot het signaal stopt. Zolang dit loopt, opent Android geen nieuwe tab. */
export async function readTags(signal: AbortSignal, onTag: (t: TagInfo) => void, onUnreadable: () => void) {
  const reader = new window.NDEFReader!();
  reader.addEventListener("reading", (e) => {
    const { serialNumber, message } = e as NdefReadingEvent;
    const url = message.records.find((r) => r.recordType === "url" || r.recordType === "absolute-url");
    onTag({
      serial: serialNumber,
      url: url?.data ? new TextDecoder().decode(url.data) : null,
      empty: message.records.every((r) => r.recordType === "empty"),
    });
  });
  reader.addEventListener("readingerror", onUnreadable);
  try {
    await reader.scan({ signal });
  } catch (e) {
    if (signal.aborted) return;
    const name = e instanceof DOMException ? e.name : "";
    throw new Error(name === "NotAllowedError" ? "Chrome mag geen NFC gebruiken. Sta NFC toe bij de instellingen van deze site."
      : name === "NotReadableError" ? "NFC staat uit. Zet het aan bij de instellingen van je telefoon."
      : "Lezen lukt niet op deze telefoon.");
  }
}
