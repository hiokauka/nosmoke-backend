import app from "./app";
import dotenv from "dotenv";

dotenv.config();

const PORT = Number(process.env.PORT) || 5000;

// Listen on 0.0.0.0 to accept connections from any network interface
// This allows phones on the same WiFi to connect
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📱 Access from phone: http://192.168.1.5:${PORT}`);
  console.log(`💻 Access from browser: http://localhost:${PORT}`);
});