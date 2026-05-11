import express from "express";
import http from "http";
import { Server } from "socket.io";
import dotenv from "dotenv";

dotenv.config();

const app = express();

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

const rooms: any = {};

io.on("connection", (socket) => {
  console.log("User connected");

  socket.on("create-room", ({ language }, callback) => {
    const roomId = crypto.randomUUID();

    rooms[roomId] = {
      users: [],
    };

    callback({ roomId });
  });

  socket.on("join-room", ({ roomId, language, userId }) => {
    socket.join(roomId);

    rooms[roomId].users.push({
      socketId: socket.id,
      userId,
      language,
    });

    io.to(roomId).emit("room-users", rooms[roomId].users);
  });

  socket.on("disconnect", () => {
    console.log("Disconnected");
  });
});

server.listen(process.env.PORT, () => {
  console.log("Server started");
});