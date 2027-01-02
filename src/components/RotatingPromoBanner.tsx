"use client";

import { useEffect, useState } from "react";

interface PromoSlide {
  href: string;
  alt: string;
  desktopSrc: string;
  mobileSrc: string;
  bgColor: string;
}

const SLIDES: PromoSlide[] = [
  {
    href: "https://havocsim.com",
    alt: "Havoc Sim Podium — Track to Runway",
    desktopSrc: "/banner/Sim-Podium-Track-to-Runway-1200x125.png",
    mobileSrc: "/banner/Sim-Podium-Track-to-Runway-750x180.png",
    bgColor: "#0b0b0c",
  },
  {
    href: "https://havochobby.com",
    alt: "Havoc Hobby Store",
    desktopSrc: "/banner/banner_havoc_hobby_custom.png",
    mobileSrc: "/banner/Havoc-Hobby-750x180.png",
    bgColor: "#0d1b2a",
  },
];

export default function RotatingPromoBanner() {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % SLIDES.length);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  const current = SLIDES[activeIndex];

  return (
    <div className="w-full bg-white pb-3.5 sm:pb-4">
      <div
        style={{
          width: "100%",
          maxWidth: "100%",
          margin: 0,
          borderRadius: 0,
          overflow: "hidden",
          padding: 0,
          backgroundColor: current.bgColor,
        }}
        className="relative border-b border-gray-200 shadow-sm"
      >
        <a
          href={current.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={current.alt}
          style={{ display: "block", width: "100%", margin: 0, padding: 0 }}
        >
          <picture style={{ display: "block", width: "100%" }}>
            <source media="(max-width: 768px)" srcSet={current.mobileSrc} />
            <img
              src={current.desktopSrc}
              alt={current.alt}
              style={{ width: "100%", height: "auto", display: "block" }}
              className="transition-opacity duration-500"
            />
          </picture>
        </a>

        {/* Subtle clickable slide dots */}
        <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10">
          {SLIDES.map((slide, idx) => (
            <button
              key={slide.href}
              type="button"
              aria-label={`Show ${slide.alt}`}
              onClick={(e) => {
                e.preventDefault();
                setActiveIndex(idx);
              }}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                idx === activeIndex
                  ? "w-5 bg-[#ff5a1f] shadow-sm"
                  : "w-1.5 bg-white/60 hover:bg-white"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
