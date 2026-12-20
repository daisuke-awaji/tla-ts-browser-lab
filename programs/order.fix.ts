type Status = "cart" | "paid" | "shipped" | "cancelled";
let status: Status = "cart";
let shipped = false;
let refunded = false;

export const pay = () => {
  if (status === "cart") status = "paid";
};
export const ship = () => {
  if (status === "paid") {
    status = "shipped";
    shipped = true;
  }
};
// 修正版：発送後はキャンセルできない（返品は別の手続き）。
export const cancel = () => {
  if (status === "cancelled" || status === "shipped") return;
  if (status === "paid") refunded = true;
  status = "cancelled";
};

export const neverRefundShipped = () => !(shipped && refunded);
