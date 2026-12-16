"use client";

import {
  MAX_PHOTOS,
  type PhotoStatus,
  type PhotoUploads,
} from "./usePhotoUploads";

const STATUS_TEXT: Partial<Record<PhotoStatus, string>> = {
  preparing: "준비 중…",
  queued: "대기 중…",
  uploading: "올리는 중…",
  uploaded: "완료",
};

/** 구매요청 등록 폼의 사진 선택·미리보기·업로드 상태 영역. id="photos"는 오류 포커스 대상이다. */
export function PhotoPicker({
  photos,
  error,
}: {
  photos: PhotoUploads;
  error?: string;
}) {
  const { items } = photos;
  const full = items.length >= MAX_PHOTOS;
  return (
    <div
      className="form-field photo-field"
      id="photos"
      tabIndex={-1}
      role="group"
      aria-label="사진 첨부"
    >
      <label
        className={"button secondary photo-add" + (full ? " disabled" : "")}
        htmlFor="photo-add"
      >
        사진 추가 ({items.length}/{MAX_PHOTOS})
        <input
          id="photo-add"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={full}
          aria-describedby="photo-help"
          onChange={(event) => {
            photos.add(Array.from(event.target.files ?? []));
            // 같은 파일을 다시 고를 수 있도록 선택 값을 비운다.
            event.target.value = "";
          }}
        />
      </label>
      <p id="photo-help" className="muted photo-help">
        선택 사항 · 최대 {MAX_PHOTOS}장, JPG/PNG/WEBP · 첫 사진이 대표
        사진이에요.
        {full && " 사진은 최대 5장까지 올릴 수 있어요."}
      </p>
      {photos.message && (
        <p className="field-error" id="photos-message">
          {photos.message}
        </p>
      )}
      {error && (
        <p className="field-error" id="photos-error">
          {error}
        </p>
      )}
      {items.length > 0 && (
        <ul className="photo-grid">
          {items.map((item, index) => {
            const number = index + 1;
            return (
              <li
                key={item.key}
                className={"photo-item " + item.status}
                aria-busy={
                  item.status === "preparing" ||
                  item.status === "queued" ||
                  item.status === "uploading"
                }
              >
                <div className="photo-thumb">
                  {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 blob 미리보기라 최적화 대상이 아니다 */}
                  <img src={item.previewUrl} alt={`첨부 사진 ${number}`} />
                  {index === 0 && <span className="photo-badge">대표</span>}
                  <button
                    type="button"
                    className="photo-remove"
                    aria-label={`사진 ${number} 삭제`}
                    onClick={() => photos.remove(item.key)}
                  >
                    ×
                  </button>
                </div>
                {STATUS_TEXT[item.status] && (
                  <p className="photo-status">{STATUS_TEXT[item.status]}</p>
                )}
                {item.status === "failed" && (
                  <>
                    <p className="field-error" role="alert">
                      {item.message}
                    </p>
                    {item.blob && (
                      <button
                        type="button"
                        className="button secondary"
                        aria-label={`사진 ${number} 다시 시도`}
                        onClick={() => photos.retry(item.key)}
                      >
                        다시 시도
                      </button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
