// The face service already reduces inputs to 1600px. Resize before transfer on
// metered links and avoid recompressing small JPEGs. Never persist a selfie.
export async function prepareSelfie(file: File): Promise<File> {
  if (!file.size || !["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Choose a JPEG, PNG or WebP selfie.");
  if (file.size > 32 * 1024 * 1024) throw new Error("Choose a smaller photo or use the camera.");
  const url = URL.createObjectURL(file);
  const image = new Image();
  const canvas = document.createElement("canvas");
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    if (scale === 1 && file.type === "image/jpeg" && file.size <= 512 * 1024) return file;
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx || !canvas.width || !canvas.height) throw new Error();
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.9);
    });
    if (!blob?.size) throw new Error();
    return new File([blob], "selfie.jpg", { type: "image/jpeg" });
  } catch {
    throw new Error("We couldn’t read that photo. Try another selfie.");
  } finally {
    canvas.width = canvas.height = 0;
    URL.revokeObjectURL(url);
  }
}
