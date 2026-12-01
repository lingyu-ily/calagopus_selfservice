import { useEffect, useState } from "react";

export function useImageReady(imageUrl: string | null): boolean {
	const [readyUrl, setReadyUrl] = useState<string | null>(null);

	useEffect(() => {
		setReadyUrl(null);
		if (!imageUrl) return;

		let active = true;
		const image = new Image();
		image.onload = () => active && setReadyUrl(imageUrl);
		image.onerror = () => active && setReadyUrl(null);
		image.src = imageUrl;

		return () => {
			active = false;
			image.onload = null;
			image.onerror = null;
		};
	}, [imageUrl]);

	return readyUrl === imageUrl;
}
