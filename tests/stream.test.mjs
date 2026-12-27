import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../static/js/stream.js", import.meta.url), "utf8");

function room(onLeave = async () => {}) {
    const tiles = new Map();
    const status = { classList: { toggle() {} } };
    const streams = {
        appendChild(tile) { tiles.set(tile.id, tile); },
        querySelectorAll() { return [...tiles.values()]; },
    };
    const context = {
        window: { addEventListener() {} },
        document: {
            getElementById(id) {
                if (id === "room-status") return status;
                if (id === "video-streams") return streams;
                return tiles.get(id);
            },
            createElement() {
                return { append() {}, appendChild() {}, remove() { tiles.delete(this.id); } };
            },
        },
        mockClient: { leave: onLeave, subscribe: user => user.ready },
    };
    runInNewContext(script + '\nclient = mockClient; createPlayer(1, "Local");', context);
    return { exit: context.leaveRoom, publish: context.handleUserPublished, leave: context.handleUserLeft, status, tiles };
}

function guest() {
    let resolve;
    const ready = new Promise(done => { resolve = done; });
    const played = [];
    return {
        uid: 7, ready, resolve, played,
        audioTrack: { play: () => played.push("audio") },
        videoTrack: { play: () => played.push("video") },
    };
}

test("concurrent audio and video share one guest tile", async () => {
    const { publish, leave, status } = room();
    const user = guest();
    const jobs = [publish(user, "audio"), publish(user, "video")];
    user.resolve();
    await Promise.all(jobs);
    assert.deepEqual(user.played, ["audio", "video"]);
    assert.equal(status.textContent, "2 participants connected");
    leave(user);
    assert.equal(status.textContent, "1 participant connected");
});

test("a late subscription cannot restore a departed guest", async () => {
    const { publish, leave, status } = room();
    const user = guest();
    const job = publish(user, "audio");
    leave(user);
    user.resolve();
    await job;
    assert.equal(status.textContent, "1 participant connected");
    assert.deepEqual(user.played, []);
});

test("a reused UID does not revive the previous connection", async () => {
    const { publish, leave, tiles } = room();
    const old = guest();
    const next = guest();
    const job = publish(old, "video");
    leave(old);
    next.resolve();
    await publish(next, "video");
    old.resolve();
    await job;
    assert.deepEqual(old.played, []);
    assert.deepEqual(next.played, ["video"]);
    assert.equal(tiles.size, 2);
});

test("leaving locally ignores both pending and new guest streams during teardown", async () => {
    let finish;
    const leaving = new Promise(resolve => { finish = resolve; });
    const { publish, exit, tiles } = room(() => leaving);
    const pending = guest();
    const late = guest();
    late.uid = 8;
    const audio = publish(pending, "audio");
    const departure = exit();
    const video = publish(late, "video");
    pending.resolve();
    late.resolve();
    await Promise.all([audio, video]);
    finish();
    await departure;
    assert.deepEqual(pending.played, []);
    assert.deepEqual(late.played, []);
    assert.equal(tiles.size, 1);
});
