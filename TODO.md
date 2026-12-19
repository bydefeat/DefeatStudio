# Việc còn dở: component mới của Discord (changelog 17/12/2026)

Changelog: https://docs.discord.com/developers/change-log#overflow-menus-collapsibles-color-pickers-and-thumbnail-sizes

DefeatScript 1.8.0 (đã có trên npm) đã có các hàm: `$addCollapsible`, `$addCollapsibleItem`, `$addOverflowMenu`, `$addMenuGroup`, `$addMenuItem`, `$isMenuItem`, `$addColorPicker`, `$addThumbnail[url;description?;spoiler?;size?]`.

Studio phải hỗ trợ các component sau:

| Component | Type | Dùng ở |
|---|---|---|
| Collapsible | 24 | tin nhắn |
| Overflow Menu | 25 | tin nhắn |
| Menu Action Item | 26 | trong Overflow Menu |
| Color Picker | 28 | modal, bên trong Label |
| Thumbnail `size` | 0–4 | `LargeResponsive`, `Large`, `MediumResponsive`, `Medium`, `Small` |

## Trạng thái

Commit này là bản đang làm dở: một subagent bị dừng giữa chừng và chưa ai rà lại. CHƯA phát hành, các version vẫn giữ nguyên.

Đã sửa (chưa rà lại):

- `packages/preview/src`: `preview.tsx`, `context.tsx`, `types.ts`, `index.ts` (phần preview)
- `packages/studio/src/core`: `message.ts` (sinh code), `limits.ts`, `types.ts`, `index.ts`
- `packages/studio-ui/src`: `components/ui/color-picker.tsx`, `components/ui/index.ts`, `playground/channel.tsx`

**Typecheck đang lỗi, CI sẽ đỏ.** Ở `studio-ui`, `CollapsibleItem[] | MediaItem[]` đang dùng chung trường `items`:

- `src/designer/blocks.tsx` dòng 1048, 1053, 1054, 1064, 1164
- `src/designer/model.ts` dòng 175

## Việc cần làm

- [ ] Rà lại toàn bộ commit này.
- [ ] Sửa lỗi typecheck ở trên.
- [ ] Designer (`studio-ui/src/designer/model.ts`, `blocks.tsx`):
  - thêm, sửa, sắp xếp và xoá Collapsible cùng các item (1–10 item, label và description tối đa 100 ký tự);
  - Overflow Menu cùng group và item (tối đa 8 item, đặt trong action row cạnh nút hoặc làm accessory của section);
  - Color Picker trong modal;
  - chọn size cho Thumbnail.
- [ ] Preview:
  - collapsible bấm mở/đóng được (chỉ lưu state ở máy người xem);
  - menu "…" tự làm, có group, label, description, kiểu Danger, kiểu Link và trạng thái disabled;
  - color picker trong modal dùng color picker riêng của Studio;
  - 5 size thumbnail.
- [ ] Sim:
  - bấm menu item gửi interaction với `component_type` 26 kèm custom_id, giống bấm nút;
  - submit color picker trả về số nguyên, hoặc null.
- [ ] Nâng `@bydefeat/defeatscript` lên `^1.8.0`, chạy `bun install`, chạy lại `bun run catalog` trong `packages/studio`.
- [ ] Thêm test cho sinh code, giới hạn, preview và sim.
- [ ] Chạy `bun run lint`, `bun run typecheck`, `bun test` và các test e2e.
- [ ] Chạy ở cổng 5173, chụp màn hình rồi xem bằng mắt cả sáng lẫn tối. Không ghép nhiều ảnh vào một.
- [ ] Phát hành:
  - tăng version minor cho preview, studio và sim (nếu sửa);
  - viết CHANGELOG;
  - push rồi theo dõi CI và Release.
- [ ] Sau khi phát hành, cập nhật docs Studio (trang hướng dẫn và ảnh chụp) và kiểm tra `simulate` của DefeatMCP.

## Luật bắt buộc

- Cấm mọi UI gốc của trình duyệt: select, `<input type=color>`, alert, confirm, prompt, menu chuột phải. Tất cả dùng component trong `studio-ui/src/components/ui`, bấm chuột phải thì mở context menu riêng.
- Phải mượt và nhanh, không lỗi state, không trùng lặp.
- Không viết comment trong code.
