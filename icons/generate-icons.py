"""
아이콘 생성 스크립트
실행: python generate-icons.py
요구사항: pip install Pillow
"""

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    print("Pillow 미설치. 설치 중...")
    import subprocess
    subprocess.run(["pip", "install", "Pillow"], check=True)
    from PIL import Image, ImageDraw, ImageFont

SIZES = [16, 32, 48, 128]

def create_icon(size: int) -> None:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # 배경: 진한 남색 원형
    padding = max(1, size // 16)
    draw.ellipse(
        [padding, padding, size - padding, size - padding],
        fill=(30, 58, 138, 255),  # #1E3A8A (dark blue)
    )

    # 텍스트: "CC" (작은 사이즈는 "C" 하나만)
    label = "C" if size <= 32 else "CC"
    font_size = max(6, int(size * 0.38))

    try:
        font = ImageFont.truetype("arial.ttf", font_size)
    except OSError:
        font = ImageFont.load_default()

    bbox = draw.textbbox((0, 0), label, font=font)
    text_w = bbox[2] - bbox[0]
    text_h = bbox[3] - bbox[1]
    x = (size - text_w) / 2 - bbox[0]
    y = (size - text_h) / 2 - bbox[1]
    draw.text((x, y), label, fill=(255, 255, 255, 255), font=font)

    output_path = f"icon-{size}.png"
    img.save(output_path, "PNG")
    print(f"  생성 완료: {output_path} ({size}x{size})")


if __name__ == "__main__":
    print("Context-Capture 아이콘 생성 중...")
    for size in SIZES:
        create_icon(size)
    print("완료.")
