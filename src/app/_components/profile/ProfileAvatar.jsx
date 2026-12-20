"use client";

import { User } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

export default function ProfileAvatar({
  src,
  name,
  className,
  sizes = "96px",
  preload = false,
  textClassName = "text-2xl font-bold",
}) {
  const [failedSource, setFailedSource] = useState("");
  const imageSource = typeof src === "string" ? src.trim() : "";
  const initial =
    typeof name === "string" ? name.trim().charAt(0).toUpperCase() : "";

  return (
    <div
      className={`relative grid place-items-center overflow-hidden bg-primary/10 text-primary ${className}`}
    >
      {imageSource && failedSource !== imageSource ? (
        <Image
          src={imageSource}
          alt=""
          fill
          sizes={sizes}
          preload={preload}
          unoptimized
          onError={() => setFailedSource(imageSource)}
          className="object-cover"
        />
      ) : (
        <span aria-hidden="true" className={textClassName}>
          {initial || <User className="size-8" />}
        </span>
      )}
    </div>
  );
}
