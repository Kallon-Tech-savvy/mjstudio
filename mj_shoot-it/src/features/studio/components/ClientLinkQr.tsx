import { useEffect, useState } from "react";

/**
 * A QR code for the private client link, drawn in this browser only. The link
 * contains a secret, so it is never sent to a QR service, stored or logged;
 * the image exists only while this panel is open and the link is on screen.
 */
export function ClientLinkQr({
  url,
  onShown,
}: {
  url: string;
  onShown?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open || !url) {
      setImage("");
      return;
    }
    let active = true;
    setFailed(false);
    import("qrcode")
      .then((QRCode) =>
        QRCode.toDataURL(url, {
          errorCorrectionLevel: "M",
          margin: 2,
          width: 256,
          color: { dark: "#000000", light: "#ffffff" },
        }),
      )
      .then((dataUrl) => {
        if (active) setImage(dataUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      setImage("");
    };
  }, [open, url]);

  return (
    <details
      className="help-details"
      open={open}
      onToggle={(event) => {
        const isOpen = event.currentTarget.open;
        setOpen(isOpen);
        if (isOpen) onShown?.();
      }}
    >
      <summary>Show QR code for in-person sharing</summary>
      <div className="qr-panel">
        <p className="muted">
          Let your client scan this from your screen. It opens the private
          gallery sign-in, and they still need the PIN. Do not post or print it.
        </p>
        {failed ? (
          <p className="muted">
            The QR code could not be drawn. Copy the link instead.
          </p>
        ) : image ? (
          <img
            className="qr-image"
            src={image}
            width={256}
            height={256}
            alt="QR code for the private client gallery link. Scanning opens the gallery sign-in; the PIN is still required."
          />
        ) : (
          <p className="muted">Drawing the QR code…</p>
        )}
      </div>
    </details>
  );
}
