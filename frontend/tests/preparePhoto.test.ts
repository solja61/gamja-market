import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { preparePhoto } from "@/features/requests/photos/preparePhoto";

const bitmap = (width = 800, height = 600) => ({
  width,
  height,
  close: vi.fn(),
});

const drawImage = vi.fn();

beforeEach(() => {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => bitmap()),
  );
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: vi.fn(() => "blob:preview"),
      revokeObjectURL: vi.fn(),
    }),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback, type) => callback(new Blob(["encoded"], { type })),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  drawImage.mockClear();
});

test.each([
  ["image/gif", "animated.gif"],
  ["image/heic", "photo.heic"],
  ["image/svg+xml", "vector.svg"],
])("%s 파일은 디코딩 전에 거부한다", async (type, name) => {
  const file = new File(["x"], name, { type });
  await expect(preparePhoto(file)).rejects.toThrow(
    "JPG, PNG, WEBP 사진만 올릴 수 있어요.",
  );
  expect(createImageBitmap).not.toHaveBeenCalled();
});

test("20MiB를 넘는 원본은 디코딩하지 않는다", async () => {
  const file = {
    name: "huge.jpg",
    type: "image/jpeg",
    size: 20 * 1024 * 1024 + 1,
  } as File;
  await expect(preparePhoto(file)).rejects.toThrow("사진이 너무 커요.");
  expect(createImageBitmap).not.toHaveBeenCalled();
});

test("긴 변을 1600px로 줄이고 비율을 유지한 WebP와 미리보기 URL을 만든다", async () => {
  const decoded = bitmap(3200, 1200);
  let canvas: HTMLCanvasElement | undefined;
  const createElement = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tagName, options) => {
    const element = createElement(tagName, options);
    if (tagName === "canvas") canvas = element as HTMLCanvasElement;
    return element;
  });
  vi.mocked(createImageBitmap).mockResolvedValueOnce(
    decoded as unknown as ImageBitmap,
  );
  const result = await preparePhoto(
    new File(["pixels"], "wide.png", { type: "image/png" }),
  );
  expect(canvas).toMatchObject({ width: 1600, height: 600 });
  expect(drawImage).toHaveBeenCalled();
  expect(result).toMatchObject({
    contentType: "image/webp",
    previewUrl: "blob:preview",
  });
  expect(result.blob.type).toBe("image/webp");
  expect(decoded.close).toHaveBeenCalledTimes(1);
});

test("WebP 인코딩이 지원되지 않으면 JPEG로 한 번 폴백한다", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob")
    .mockImplementationOnce((callback) =>
      callback(new Blob(["not-webp"], { type: "image/png" })),
    )
    .mockImplementationOnce((callback) =>
      callback(new Blob(["jpeg"], { type: "image/jpeg" })),
    );
  const result = await preparePhoto(
    new File(["pixels"], "photo.png", { type: "image/png" }),
  );
  expect(result.contentType).toBe("image/jpeg");
  expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledTimes(2);
  expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenNthCalledWith(
    1,
    expect.any(Function),
    "image/webp",
    0.85,
  );
  expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenNthCalledWith(
    2,
    expect.any(Function),
    "image/jpeg",
    0.85,
  );
});

test("재인코딩 결과가 5MiB를 넘으면 미리보기를 만들지 않고 거부한다", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback) =>
      callback(
        new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], {
          type: "image/webp",
        }),
      ),
  );
  await expect(
    preparePhoto(new File(["pixels"], "photo.jpg", { type: "image/jpeg" })),
  ).rejects.toThrow("사진은 한 장에 5MB 이하만 올릴 수 있어요.");
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

test("브라우저가 사진을 읽지 못하면 사용자용 오류를 반환한다", async () => {
  vi.mocked(createImageBitmap).mockRejectedValueOnce(
    new Error("decoder details"),
  );
  await expect(
    preparePhoto(new File(["bad"], "photo.jpg", { type: "image/jpeg" })),
  ).rejects.toThrow("사진을 읽을 수 없어요.");
});
