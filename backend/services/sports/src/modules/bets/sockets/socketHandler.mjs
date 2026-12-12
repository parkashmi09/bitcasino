// socket/socketHandler.js — mssports core, moved unchanged
import { getUserTotalExposure } from "../services/ExposureService.mjs";
// verifyPlatformToken, not decode-only: a logged-out / revoked token must stop streaming balance.
import { verifyPlatformToken } from "../../../lib/identity/platformAccounts.mjs";
import { walletService_default } from "../../../lib/services/walletService.mjs";

// Safety read only (TENEXCH): every money write pushes balance + exposure itself the moment it
// commits (lib/helper/pushBalance.mjs; the settlement worker over Redis), so this only catches a missed push.
var BALANCE_INTERVAL_MS = 3e4;
// `verify` is injectable for tests; production uses the revocation-aware verifyPlatformToken.
var setupSocketHandlers = (io, { verify = verifyPlatformToken } = {}) => {
  io.on("connection", (socket) => {
    // The room comes from the verified token, never the payload's userId: user_<id> carries that
    // player's balance and exposure pushes, so a bare id let anyone stream another player's.
    socket.on("authenticate", async (data) => {
      try {
        const token = socket.handshake.auth?.token || data?.token;
        const userId = token ? (await verify(token)).user_id : null;
        if (userId) {
          socket.join(`user_${userId}`);
          socket.userId = userId;
        }
      } catch {
        // bad or expired token: no room
      }
    });
    socket.on("getBalance", async (data) => {
      try {
        const token = socket.handshake.auth.token || data?.token;
        if (!token) {
          socket.emit("balanceUpdate", { error: "No token provided" });
          return;
        }
        const decoded = await verify(token);
        const userId = decoded.user_id;
        const userRole = (decoded.role || "USER").toUpperCase();
        const balance = await walletService_default.getUserWallet(userId, userRole);
        const total_exposure = await getUserTotalExposure(userId);
        const balanceData = {
          userId,
          balance: {
            inr_balance: balance.inr_balance,
            exposure: total_exposure !== null ? total_exposure : null
            // its total exposure of user of diffrent games combined
          },
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        };
        socket.emit("balanceUpdate", balanceData);
      } catch (err) {
        console.error("Error in getBalance socket event:", err);
        socket.emit("balanceUpdate", { error: "Failed to fetch balance", details: err.message });
      }
    });
    socket.on("subscribeBalance", async (data) => {
      try {
        const token = socket.handshake.auth.token || data?.token;
        if (!token) return;
        const decoded = await verify(token);
        const userId = decoded.user_id;
        const userRole = (decoded.role || "USER").toUpperCase();
        let inFlight = false;
        const tick = async () => {
          if (inFlight || !socket.connected) return;
          inFlight = true;
          try {
            try {
              await verify(token);
            } catch {
              // session ended since subscribing: stop the stream and the pushes
              clearInterval(socket.balanceTimer);
              socket.balanceTimer = null;
              socket.leave(`user_${userId}`);
              return;
            }
            const balance = await walletService_default.getUserWallet(userId, userRole);
            const total_exposure = await getUserTotalExposure(userId);
            if (!socket.connected) return;
            socket.emit("balanceUpdate", {
              userId,
              balance: {
                ...balance.inr_balance != null && { inr_balance: balance.inr_balance },
                ...total_exposure != null && { exposure: total_exposure }
              },
              timestamp: (/* @__PURE__ */ new Date()).toISOString()
            });
          } catch (err) {
            console.error("Error in balance tick:", err.message);
          } finally {
            inFlight = false;
          }
        };
        if (socket.balanceTimer) clearInterval(socket.balanceTimer);
        await tick();
        socket.balanceTimer = setInterval(tick, BALANCE_INTERVAL_MS);
      } catch (err) {
        console.error("Error in subscribeBalance socket event:", err.message);
      }
    });
    socket.on("unsubscribeBalance", () => {
      if (socket.balanceTimer) {
        clearInterval(socket.balanceTimer);
        socket.balanceTimer = null;
      }
    });
    socket.on("disconnect", () => {
      if (socket.balanceTimer) {
        clearInterval(socket.balanceTimer);
        socket.balanceTimer = null;
      }
    });
  });
  io.engine.on("connection_error", (err) => {
    console.error(
      "Socket.IO connection error:",
      err.code,
      err.message,
      err.context?.sid || ""
    );
  });
};

export { setupSocketHandlers };
