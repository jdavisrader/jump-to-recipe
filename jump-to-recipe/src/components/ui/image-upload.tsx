"use client";

import { useState, useCallback } from "react";
import { useDropzone, type FileRejection } from "react-dropzone";
import Image from "next/image";
import { Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { downscaleImageForUpload } from "@/lib/downscale-image";
import { mustLoadImageDirectly } from "@/lib/image-hosts";

// Large phone photos are downscaled before upload, so the picker can accept more
// than the server's per-image limit.
const MAX_SELECTABLE_SIZE_MB = 10;

function describeRejection({ file, errors }: FileRejection): string {
  if (errors.some((error) => error.code === "file-too-large")) {
    return `${file.name} is too large. Maximum size is ${MAX_SELECTABLE_SIZE_MB}MB.`;
  }
  if (errors.some((error) => error.code === "file-invalid-type")) {
    return `${file.name} isn't a supported image. Please choose a PNG, JPG, GIF, or WebP file.`;
  }
  return errors[0]?.message ?? `${file.name} can't be uploaded.`;
}

interface ImageUploadProps {
  category: "recipes" | "cookbooks" | "avatars";
  value?: string | null;
  onChange: (url: string) => void;
  onRemove?: () => void;
  disabled?: boolean;
  className?: string;
  /** Shape of the uploaded-image preview; defaults to a square */
  previewClassName?: string;
  placeholder?: string;
}

export function ImageUpload({
  category,
  value,
  onChange,
  onRemove,
  disabled,
  className,
  previewClassName = "aspect-square",
  placeholder = "Upload an image",
}: ImageUploadProps) {
  const [isUploading, setIsUploading] = useState(false);

  const uploadFile = useCallback(async (file: File) => {
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append('file', await downscaleImageForUpload(file));
      formData.append('category', category);

      const response = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Upload failed');
      }

      const result = await response.json();
      
      if (result.success && result.file?.url) {
        onChange(result.file.url);
      } else {
        throw new Error('Upload failed - no URL returned');
      }
    } catch (error) {
      console.error("Upload error:", error);
      // You might want to show a toast notification here
      alert(error instanceof Error ? error.message : 'Upload failed');
    } finally {
      setIsUploading(false);
    }
  }, [category, onChange]);

  const onDrop = useCallback(
    (acceptedFiles: File[], fileRejections: FileRejection[]) => {
      if (disabled) return;

      if (fileRejections.length > 0) {
        alert(describeRejection(fileRejections[0]));
        return;
      }

      if (acceptedFiles.length > 0) {
        uploadFile(acceptedFiles[0]);
      }
    },
    [disabled, uploadFile]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      "image/*": [".png", ".jpg", ".jpeg", ".gif", ".webp"],
    },
    maxFiles: 1,
    maxSize: MAX_SELECTABLE_SIZE_MB * 1024 * 1024,
    disabled: disabled || isUploading,
  });

  const loading = isUploading;

  if (value) {
    return (
      <div className={cn("relative group", className)}>
        <div className={cn("relative w-full overflow-hidden rounded-lg border", previewClassName)}>
          <Image
            src={value}
            alt="Uploaded image"
            fill
            unoptimized={mustLoadImageDirectly(value)}
            className="object-cover"
          />
          {onRemove && !disabled && (
            <Button
              type="button"
              onClick={onRemove}
              variant="destructive"
              size="sm"
              aria-label="Remove image"
              // Hover-to-reveal only where hover exists; touch screens always show it
              className="absolute right-2 top-2 transition-opacity focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      {...getRootProps()}
      className={cn(
        "border-2 border-dashed border-border rounded-lg p-6 text-center cursor-pointer transition-colors hover:border-muted-foreground",
        isDragActive && "border-primary bg-accent/30",
        loading && "opacity-50 cursor-not-allowed",
        disabled && "cursor-not-allowed opacity-50",
        className
      )}
    >
      <input {...getInputProps()} />
      <div className="flex flex-col items-center justify-center space-y-2">
        {loading ? (
          <>
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-foreground" />
            <p className="text-sm text-muted-foreground">Uploading...</p>
          </>
        ) : (
          <>
            <Upload className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-foreground">
              {isDragActive ? "Drop the image here" : placeholder}
            </p>
            <p className="text-xs text-muted-foreground">
              PNG, JPG, GIF up to {MAX_SELECTABLE_SIZE_MB}MB
            </p>
          </>
        )}
      </div>
    </div>
  );
}