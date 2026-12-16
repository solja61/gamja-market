"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { createPhotoUpload, uploadToStorage } from "@/lib/api/photos";
import {
  checkPhotoFile,
  preparePhoto,
  type PhotoContentType,
} from "./preparePhoto";

export const MAX_PHOTOS = 5;
const MAX_CONCURRENT_UPLOADS = 2;

export type PhotoStatus =
  "preparing" | "queued" | "uploading" | "uploaded" | "failed";

export interface PhotoItem {
  key: string;
  status: PhotoStatus;
  previewUrl?: string;
  blob?: Blob;
  contentType?: PhotoContentType;
  /** 업로드가 끝난 뒤 서버가 발급한 사진 ID. 메모리에만 둔다. */
  photoId?: string;
  message?: string;
}

const MSG_UPLOAD_FAILED = "사진을 올리지 못했어요. 다시 시도해 주세요.";
const MSG_STORAGE = "지금은 사진을 올릴 수 없어요. 사진 없이 등록할 수 있어요.";
const MSG_RATE_LIMITED =
  "사진을 너무 많이 올렸어요. 잠시 후 다시 시도해 주세요.";
const MSG_EXPIRED = "로그인이 만료돼 사진을 올리지 못했어요.";

function failureMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return MSG_EXPIRED;
    if (error.code === "STORAGE_UNAVAILABLE") return MSG_STORAGE;
    if (error.code === "RATE_LIMITED") return MSG_RATE_LIMITED;
    if (error.status === 422) {
      const [first] = Object.values(error.fields).flat();
      if (first) return first;
    }
  }
  return MSG_UPLOAD_FAILED;
}

interface Store {
  items: PhotoItem[];
  active: number;
  sequence: number;
  controllers: Map<string, AbortController>;
  revoked: Set<string>;
}

/**
 * 사진마다 독립적인 준비→업로드 상태 머신. 선택 즉시 업로드하고 동시에 2장까지만 진행한다.
 * 상태는 사진 ID를 포함해 메모리에만 두며 localStorage에 저장하지 않는다.
 */
export function usePhotoUploads({
  onAuthExpired,
}: { onAuthExpired?: () => void } = {}) {
  const [items, setItems] = useState<PhotoItem[]>([]);
  const [message, setMessage] = useState("");
  const store = useRef<Store>({
    items: [],
    active: 0,
    sequence: 0,
    controllers: new Map(),
    revoked: new Set(),
  });
  const expiredRef = useRef(onAuthExpired);
  useEffect(() => {
    expiredRef.current = onAuthExpired;
  });

  const commit = useCallback((next: PhotoItem[]) => {
    store.current.items = next;
    setItems(next);
  }, []);

  const patch = useCallback(
    (key: string, changes: Partial<PhotoItem>) => {
      const { items: current } = store.current;
      if (!current.some((item) => item.key === key)) return;
      commit(
        current.map((item) =>
          item.key === key ? { ...item, ...changes } : item,
        ),
      );
    },
    [commit],
  );

  const revoke = useCallback((url: string | undefined) => {
    if (!url || store.current.revoked.has(url)) return;
    store.current.revoked.add(url);
    URL.revokeObjectURL(url);
  }, []);

  // pump와 upload는 서로를 참조하므로 ref를 통해 연결한다.
  const pumpRef = useRef<() => void>(() => {});

  const upload = useCallback(
    async (key: string) => {
      const target = store.current.items.find((item) => item.key === key);
      if (!target?.blob || !target.contentType) return;
      const controller = new AbortController();
      store.current.controllers.set(key, controller);
      try {
        const ticket = await createPhotoUpload(
          { contentType: target.contentType, size: target.blob.size },
          controller.signal,
        );
        await uploadToStorage(ticket, target.blob, controller.signal);
        patch(key, {
          status: "uploaded",
          photoId: ticket.id,
          message: undefined,
        });
      } catch (error) {
        // 삭제·언마운트로 취소된 항목은 더 이상 화면에 없다.
        if (controller.signal.aborted) return;
        patch(key, {
          status: "failed",
          photoId: undefined,
          message: failureMessage(error),
        });
        if (error instanceof ApiError && error.status === 401) {
          expiredRef.current?.();
        }
      } finally {
        store.current.controllers.delete(key);
        store.current.active -= 1;
        pumpRef.current();
      }
    },
    [patch],
  );

  useEffect(() => {
    pumpRef.current = () => {
      const state = store.current;
      while (state.active < MAX_CONCURRENT_UPLOADS) {
        const next = state.items.find((item) => item.status === "queued");
        if (!next) return;
        state.active += 1;
        patch(next.key, { status: "uploading" });
        void upload(next.key);
      }
    };
  }, [patch, upload]);

  const add = useCallback(
    (files: File[]) => {
      const state = store.current;
      const notes: string[] = [];
      const room = MAX_PHOTOS - state.items.length;
      const accepted: File[] = [];
      for (const file of files) {
        const problem = checkPhotoFile(file);
        if (problem) {
          if (!notes.includes(problem)) notes.push(problem);
        } else accepted.push(file);
      }
      if (accepted.length > room) {
        notes.push(
          room > 0
            ? `사진은 최대 ${MAX_PHOTOS}장까지 올릴 수 있어요. 선택한 사진 중 앞의 ${room}장만 추가했어요.`
            : `사진은 최대 ${MAX_PHOTOS}장까지 올릴 수 있어요.`,
        );
      }
      setMessage(notes.join(" "));
      const chosen = accepted.slice(0, Math.max(room, 0));
      if (!chosen.length) return;

      const created = chosen.map((file) => ({
        file,
        key: "photo-" + ++state.sequence,
      }));
      commit([
        ...state.items,
        ...created.map(({ key }): PhotoItem => ({ key, status: "preparing" })),
      ]);
      for (const { file, key } of created) {
        preparePhoto(file).then(
          (prepared) => {
            if (!store.current.items.some((item) => item.key === key)) {
              revoke(prepared.previewUrl);
              return;
            }
            patch(key, {
              status: "queued",
              blob: prepared.blob,
              contentType: prepared.contentType,
              previewUrl: prepared.previewUrl,
            });
            pumpRef.current();
          },
          (error: unknown) => {
            commit(store.current.items.filter((item) => item.key !== key));
            const text =
              error instanceof Error ? error.message : "사진을 읽을 수 없어요.";
            setMessage((previous) =>
              previous.includes(text)
                ? previous
                : (previous + " " + text).trim(),
            );
          },
        );
      }
    },
    [commit, patch, revoke],
  );

  const remove = useCallback(
    (key: string) => {
      const target = store.current.items.find((item) => item.key === key);
      if (!target) return;
      store.current.controllers.get(key)?.abort();
      revoke(target.previewUrl);
      commit(store.current.items.filter((item) => item.key !== key));
      setMessage("");
    },
    [commit, revoke],
  );

  /** 실패한 사진을 새 티켓부터 다시 올린다. */
  const retry = useCallback(
    (key: string) => {
      const target = store.current.items.find((item) => item.key === key);
      if (target?.status !== "failed" || !target.blob) return;
      patch(key, { status: "queued", photoId: undefined, message: undefined });
      pumpRef.current();
    },
    [patch],
  );

  /** 서버가 거부한 사진(등록 422)을 실패 상태로 바꾸고 사진 ID를 버린다. */
  const reject = useCallback(
    (key: string, reason: string) =>
      patch(key, { status: "failed", photoId: undefined, message: reason }),
    [patch],
  );

  /** 미리보기 object URL을 모두 해제한다(등록 성공 후). */
  const release = useCallback(() => {
    for (const item of store.current.items) revoke(item.previewUrl);
  }, [revoke]);

  useEffect(() => {
    const current = store.current;
    return () => {
      current.controllers.forEach((controller) => controller.abort());
      for (const item of current.items) {
        if (item.previewUrl && !current.revoked.has(item.previewUrl)) {
          current.revoked.add(item.previewUrl);
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, []);

  return {
    items,
    message,
    add,
    remove,
    retry,
    reject,
    release,
    busy: items.some((item) =>
      ["preparing", "queued", "uploading"].includes(item.status),
    ),
    hasFailed: items.some((item) => item.status === "failed"),
  };
}

export type PhotoUploads = ReturnType<typeof usePhotoUploads>;
