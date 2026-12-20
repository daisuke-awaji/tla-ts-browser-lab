// 注文の状態遷移：カート → 支払済み → 発送済み、どこからでもキャンセルできる。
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
export const cancel = () => {
  if (status === "cancelled") return;
  if (status !== "cart") refunded = true; // 支払い後なら返金する
  status = "cancelled";
};

// 発送した注文に返金してはいけない
export const neverRefundShipped = () => !(shipped && refunded);
