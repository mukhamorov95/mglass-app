"use client";
import { useRef, useState } from "react";

export default function StoryGallery({ photos }: { photos: { src: string; alt: string }[] }) {
  const [index, setIndex] = useState(0);
  const start = useRef(0);
  const current = photos[index];
  function move(step: number) {
    setIndex(i => (i + step + photos.length) % photos.length);
  }
  return <div className="gallery"><figure>
    <div className="slide">
      <img src={current.src} alt={current.alt}
        onTouchStart={e => { start.current = e.changedTouches[0].clientX; }}
        onTouchEnd={e => { const delta = e.changedTouches[0].clientX - start.current; if (Math.abs(delta) > 40) move(delta < 0 ? 1 : -1); }} />
      <span className="count">{index + 1} / {photos.length}</span>
      <button className="prev arrow" aria-label="Предыдущее фото" onClick={() => move(-1)}>‹</button>
      <button className="next arrow" aria-label="Следующее фото" onClick={() => move(1)}>›</button>
    </div><figcaption>{current.alt}</figcaption></figure>
    <div className="thumbs">{photos.map((photo, i) => <button key={photo.src} aria-label={`Фото ${i + 1}`} aria-pressed={i === index} onClick={() => setIndex(i)}><img src={photo.src} alt="" aria-hidden="true" /></button>)}</div>
  </div>;
}
