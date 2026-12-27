const roomElement = document.getElementById("room");
const streamsElement = document.getElementById("video-streams");
const statusElement = document.getElementById("room-status");
const cameraButton = document.getElementById("camera-btn");
const micButton = document.getElementById("mic-btn");

const appId = roomElement?.dataset.appId || "";
const channel = roomElement?.dataset.channel || "default-room";
const token = roomElement?.dataset.token || null;
const displayName = roomElement?.dataset.userName || "Guest";

const remoteSessions = new Map();
let client;
let leavingRoom = false;
let localTracks = [];
let localUid;
let cameraEnabled = true;
let micEnabled = true;

function setStatus(message, isError = false) {
    statusElement.textContent = message;
    statusElement.classList.toggle("error", isError);
}

function createPlayer(uid, name) {
    const container = document.createElement("div");
    container.className = "video-container";
    container.id = `user-container-${uid}`;

    const label = document.createElement("div");
    label.className = "username-wrapper";
    const labelText = document.createElement("span");
    labelText.className = "user-name";
    labelText.textContent = name;
    label.appendChild(labelText);

    const player = document.createElement("div");
    player.className = "video-player";
    player.id = `user-${uid}`;

    container.append(label, player);
    streamsElement.appendChild(container);
    return player;
}

function removePlayer(uid) {
    document.getElementById(`user-container-${uid}`)?.remove();
}

function updateParticipantCount() {
    const count = streamsElement.querySelectorAll(".video-container").length;
    setStatus(`${count} participant${count === 1 ? "" : "s"} connected`);
}

async function handleUserPublished(user, mediaType) {
    if (leavingRoom) return;
    // Audio and video share a session until this UID leaves the room.
    if (!remoteSessions.has(user.uid)) {
        remoteSessions.set(user.uid, Symbol());
    }
    const session = remoteSessions.get(user.uid);
    await client.subscribe(user, mediaType);
    if (remoteSessions.get(user.uid) !== session) return;

    if (!document.getElementById(`user-container-${user.uid}`)) {
        createPlayer(user.uid, `Guest ${user.uid}`);
    }

    if (mediaType === "video") {
        user.videoTrack.play(`user-${user.uid}`);
    }

    if (mediaType === "audio") {
        user.audioTrack.play();
    }

    updateParticipantCount();
}

function handleUserLeft(user) {
    remoteSessions.delete(user.uid);
    removePlayer(user.uid);
    updateParticipantCount();
}

async function joinRoom() {
    if (!roomElement) return;

    if (!appId) {
        setStatus("Set AGORA_APP_ID and optional AGORA_TEMP_TOKEN to enable live video.", true);
        return;
    }

    if (!window.AgoraRTC) {
        setStatus("Agora Web SDK failed to load.", true);
        return;
    }

    client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });
    client.on("user-published", handleUserPublished);
    client.on("user-left", handleUserLeft);

    localUid = await client.join(appId, channel, token, null);
    localTracks = await AgoraRTC.createMicrophoneAndCameraTracks();

    createPlayer(localUid, displayName);
    localTracks[1].play(`user-${localUid}`);

    await client.publish(localTracks);
    updateParticipantCount();
}

async function leaveRoom() {
    leavingRoom = true;
    remoteSessions.clear();
    for (const track of localTracks) {
        track.stop();
        track.close();
    }

    if (client) {
        await client.leave();
    }
}

cameraButton?.addEventListener("click", async () => {
    const videoTrack = localTracks[1];
    if (!videoTrack) return;

    cameraEnabled = !cameraEnabled;
    await videoTrack.setEnabled(cameraEnabled);
    cameraButton.textContent = cameraEnabled ? "Camera on" : "Camera off";
    cameraButton.classList.toggle("is-off", !cameraEnabled);
});

micButton?.addEventListener("click", async () => {
    const audioTrack = localTracks[0];
    if (!audioTrack) return;

    micEnabled = !micEnabled;
    await audioTrack.setEnabled(micEnabled);
    micButton.textContent = micEnabled ? "Mic on" : "Mic off";
    micButton.classList.toggle("is-off", !micEnabled);
});

window.addEventListener("beforeunload", leaveRoom);

joinRoom().catch((error) => {
    console.error(error);
    setStatus("Could not join the video room. Check Agora credentials and browser permissions.", true);
});
