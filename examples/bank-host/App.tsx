import AttestClient from "attest-native";
import React, { useCallback, useState } from "react";
import {
  Button,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

const DEFAULT_API = Platform.select({
  android: "http://10.0.2.2:3001",
  ios: "http://localhost:3001",
  default: "http://localhost:3001",
}) as string;

const BASE_URL = process.env.BANK_API_URL ?? DEFAULT_API;

export default function App() {
  const [amount, setAmount] = useState("10");
  const [log, setLog] = useState<string>("");
  const [verdictJson, setVerdictJson] = useState<string>("");

  const setup = useCallback(async () => {
    try {
      await AttestClient.configure({
        baseUrl: BASE_URL,
        mode: "mock",
        androidCloudProjectNumber: "0",
      });
      await AttestClient.attest();
      setLog((l) => `${l}\nConfigured (${BASE_URL}) and attested.`);
    } catch (e) {
      setLog((l) => `${l}\nSetup failed: ${String(e)}`);
    }
  }, []);

  const transfer = useCallback(async () => {
    try {
      const body = JSON.stringify({ amount: Number(amount) });
      const headers = await AttestClient.signRequest({
        method: "POST",
        path: "/transfer",
        body,
      });
      const res = await fetch(`${BASE_URL}/transfer`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body,
      });
      const json = await res.json();
      setVerdictJson(JSON.stringify(json.verdict ?? json, null, 2));
      setLog(
        (l) =>
          `${l}\nTransfer HTTP ${res.status} — policy=${json.policyAction ?? json.error}`,
      );
    } catch (e) {
      setLog((l) => `${l}\nTransfer failed: ${String(e)}`);
    }
  }, [amount]);

  return (
    <SafeAreaView style={styles.root}>
      <Text style={styles.title}>Attest Bank (host demo)</Text>
      <Text style={styles.hint}>API: {BASE_URL}</Text>
      <TextInput
        style={styles.input}
        value={amount}
        onChangeText={setAmount}
        keyboardType="numeric"
        placeholder="Amount"
      />
      <View style={styles.row}>
        <Button title="Setup attest" onPress={setup} />
        <Button title="Send transfer" onPress={transfer} />
      </View>
      <Text style={styles.section}>Verdict debug panel</Text>
      <ScrollView style={styles.panel}>
        <Text style={styles.mono}>{verdictJson || "No verdict yet"}</Text>
      </ScrollView>
      <Text style={styles.section}>Event log</Text>
      <ScrollView style={styles.panel}>
        <Text style={styles.mono}>{log}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 16, gap: 8 },
  title: { fontSize: 22, fontWeight: "700" },
  hint: { fontSize: 12, color: "#555" },
  input: {
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 8,
    padding: 12,
  },
  row: { flexDirection: "row", justifyContent: "space-around" },
  section: { fontWeight: "600", marginTop: 8 },
  panel: {
    flex: 1,
    backgroundColor: "#f4f4f4",
    borderRadius: 8,
    padding: 8,
  },
  mono: { fontFamily: "Menlo", fontSize: 12 },
});