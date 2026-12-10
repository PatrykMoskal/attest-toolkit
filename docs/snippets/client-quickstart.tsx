import AttestClient from "attest-native";
export async function transfer(amount: number) {
  await AttestClient.configure({ baseUrl: "https://api.example.com", mode: "real" });
  const res = await AttestClient.attestFetch("https://api.example.com/transfer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount }),
  });
  return res.json();
}
