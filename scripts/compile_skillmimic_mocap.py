#!/usr/bin/env python3
"""
Phase 2 / M1 离线动捕编译器 v2：SkillMimic BallPlay-M (.pt) -> public/assets/mocap/ballplay_clips.json

v2 升级特性：
1. 严格匹配 Three.js Euler('XYZ')⁻¹ 闭式分解与解剖边界，零单帧肩部瞬移；
2. 保留全部 20 条既有切片向后兼容，新增 8 条 BallPlay-M 光学篮球切片（总计 28 条），
   覆盖单手/双手运球衔接、右转身、对抗转身上篮、左手勾手镜像、高位摘板、护球护胸、高位接球、低位地板球拾取；
3. 导出完整 v2 运动匹配与 10 指数据（严格向后兼容 v1）：
   - rootVelQ1000: 每帧局部朝向系根速度 [vx, vy, vz] ×1000 (m/s)
   - rootTrajMm:   每帧未来根位移轨迹 [dx200, dz200, dx400, dz400, dx600, dz600] (mm)
   - fingerQ1000:  每帧 10 指独立弯曲度 [lThumb..lPinky, rThumb..rPinky] ∈ [0..1000]，
     直接从 SkillMimic 53 关节手指链提取，并在无手套静态镜头中基于 contactMask/releaseT/wristX 补充解剖拨指曲线。
"""

from __future__ import annotations

import argparse
import datetime
import gzip
import json
import math
import os
import struct
import sys
import zipfile
from typing import Dict, List, Optional, Tuple

DEFAULT_SOURCE_DIR = (
    os.environ.get("SKILLMIMIC_DIR")
    or os.environ.get("SKILLMIMIC_BALLPLAY_DIR")
    or os.path.join(os.getcwd(), "data", "mocap", "BallPlay-M")
)
OUTPUT_PATH = os.path.join(os.getcwd(), "public/assets/mocap/ballplay_clips.json")

BODY_IDX = {
    "Pelvis": 0,
    "L_Hip": 1,
    "L_Knee": 2,
    "L_Ankle": 3,
    "L_Toe": 4,
    "R_Hip": 5,
    "R_Knee": 6,
    "R_Ankle": 7,
    "R_Toe": 8,
    "Torso": 9,
    "Spine": 10,
    "Spine2": 11,
    "Chest": 12,
    "Neck": 13,
    "Head": 14,
    "L_Thorax": 15,
    "L_Shoulder": 16,
    "L_Elbow": 17,
    "L_Wrist": 18,
    "L_Middle1": 22,
    "R_Thorax": 34,
    "R_Shoulder": 35,
    "R_Elbow": 36,
    "R_Wrist": 37,
    "R_Middle1": 41,
}

# 53-body MJCF 精确 10 指关节链：(wrist_idx, p1_idx, p2_idx, p3_idx, is_thumb)
# 顺序固定：[lThumb, lIndex, lMiddle, lRing, lPinky, rThumb, rIndex, rMiddle, rRing, rPinky]
FINGER_CHAINS = [
    (18, 31, 32, 33, True),   # lThumb
    (18, 19, 20, 21, False),  # lIndex
    (18, 22, 23, 24, False),  # lMiddle
    (18, 28, 29, 30, False),  # lRing
    (18, 25, 26, 27, False),  # lPinky
    (37, 50, 51, 52, True),   # rThumb
    (37, 38, 39, 40, False),  # rIndex
    (37, 41, 42, 43, False),  # rMiddle
    (37, 47, 48, 49, False),  # rRing
    (37, 44, 45, 46, False),  # rPinky
]

POSE_KEYS = [
    "pelvisX",
    "pelvisY",
    "pelvisPitch",
    "pelvisRoll",
    "pelvisYaw",
    "spinePitch",
    "spineYaw",
    "spineRoll",
    "chestPitch",
    "chestYaw",
    "chestRoll",
    "neckYaw",
    "headPitch",
    "headYaw",
    "lClavicleZ",
    "rClavicleZ",
    "lShoulderX",
    "lShoulderY",
    "lShoulderZ",
    "lElbowX",
    "lWristX",
    "lWristZ",
    "rShoulderX",
    "rShoulderY",
    "rShoulderZ",
    "rElbowX",
    "rWristX",
    "rWristZ",
    "lHipX",
    "lHipZ",
    "lKneeX",
    "lAnkleX",
    "rHipX",
    "rHipZ",
    "rKneeX",
    "rAnkleX",
]

ANATOMY_LIMITS: Dict[str, Tuple[float, float]] = {
    "pelvisX": (-0.45, 0.45),
    "pelvisY": (-0.46, 0.32),
    "pelvisPitch": (-0.9, 0.9),
    "pelvisRoll": (-0.7, 0.7),
    "pelvisYaw": (-1.5, 1.5),
    "spinePitch": (-0.8, 1.1),
    "spineYaw": (-1.1, 1.1),
    "spineRoll": (-0.7, 0.7),
    "chestPitch": (-0.8, 0.9),
    "chestYaw": (-1.1, 1.1),
    "chestRoll": (-0.7, 0.7),
    "neckYaw": (-0.85, 0.85),
    "headPitch": (-0.9, 0.8),
    "headYaw": (-1.15, 1.15),
    "lClavicleZ": (-0.42, 0.42),
    "rClavicleZ": (-0.42, 0.42),
    "lShoulderX": (-3.25, 1.55),
    "lShoulderY": (-1.35, 1.35),
    "lShoulderZ": (-2.35, 1.25),
    "lElbowX": (-2.65, 0.0),
    "lWristX": (-1.35, 1.45),
    "lWristZ": (-0.9, 0.9),
    "rShoulderX": (-3.25, 1.55),
    "rShoulderY": (-1.35, 1.35),
    "rShoulderZ": (-1.25, 2.35),
    "rElbowX": (-2.65, 0.0),
    "rWristX": (-1.35, 1.45),
    "rWristZ": (-0.9, 0.9),
    "lHipX": (-2.15, 1.25),
    "lHipZ": (-1.15, 0.75),
    "lKneeX": (0.0, 2.55),
    "lAnkleX": (-0.95, 1.05),
    "rHipX": (-2.15, 1.25),
    "rHipZ": (-0.75, 1.15),
    "rKneeX": (0.0, 2.55),
    "rAnkleX": (-0.95, 1.05),
}

CONTACT_L_HAND_BALL = 1 << 0
CONTACT_R_HAND_BALL = 1 << 1
CONTACT_BALL_FLOOR = 1 << 2
CONTACT_L_FOOT_FLOOR = 1 << 3
CONTACT_R_FOOT_FLOOR = 1 << 4

TARGET_FPS = 30
SOURCE_FPS = 60

# 保留全部 20 条既有切片（ID 与行为 100% 向后兼容）+ 新增 8 条 BallPlay-M 光学切片（共 28 条）
CURATED_BALLPLAY = [
    # === 既有 20 条 ===
    {"id": "sm_dribble_forward", "rel": "run/013_018pickle_run_3.pt", "tag": "dribble-run", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28},
    {"id": "sm_dribble_run2", "rel": "run/013_018pickle_run2_3.pt", "tag": "dribble-sizeup", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28},
    {"id": "sm_dribble_left", "rel": "lrun/011_018pickle_lrun_1.pt", "tag": "dribble-in-and-out", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28},
    {"id": "sm_dribble_right", "rel": "rrun/012_018pickle_pick2rrun_2.pt", "tag": "dribble-in-and-out", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28},
    {"id": "sm_dribble_left_hand", "rel": "rrun/012_018pickle_pick2rrun_2.pt", "tag": "dribble-run", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28, "mirror": True},
    {"id": "sm_dribble_between_legs_1", "rel": "lleg_style1/044_006pickle_lleg_2.pt", "tag": "dribble-between-legs", "mask": "upper-only", "loop": True, "max_frames": 44},
    {"id": "sm_dribble_between_legs_2", "rel": "lleg_style2/045_017pickle_lleg_008.pt", "tag": "dribble-between-legs", "mask": "upper-only", "loop": True, "max_frames": 44},
    {"id": "sm_dribble_behind_back", "rel": "back/041_018pickle_pick2back_7.pt", "tag": "dribble-behind-back", "mask": "upper-only", "loop": True, "max_frames": 44},
    {"id": "sm_dribble_crossover", "rel": "rturn2lhand/040_018pickle_rturnover_30.pt", "tag": "dribble-crossover", "mask": "upper-only", "loop": True, "max_frames": 44},
    {"id": "sm_dribble_turn", "rel": "legturn/043_018pickle_llegturn_35.pt", "tag": "dribble-spin", "mask": "upper-only", "loop": True, "max_frames": 44},
    {"id": "sm_jump_shot", "rel": "shot_style1/005_014pickle_shot_001.pt", "tag": "shoot-jumper", "mask": "full", "loop": False, "max_frames": 46},
    {"id": "sm_jump_shot_high", "rel": "shot_style2/006_014pickle_shot_003.pt", "tag": "shoot-jumper", "mask": "full", "loop": False, "max_frames": 44},
    {"id": "sm_set_shot", "rel": "shot_style3/007_014pickle_shot_005.pt", "tag": "shoot-ft", "mask": "upper-only", "loop": False, "max_frames": 44},
    {"id": "sm_layup_right", "rel": "layup/031_015pickle_layup_001_001.pt", "tag": "layup-scoop", "mask": "full", "loop": False, "max_frames": 54},
    {"id": "sm_layup_left", "rel": "layup/031_015pickle_layup_001_001.pt", "tag": "layup-eurostep", "mask": "full", "loop": False, "max_frames": 54, "mirror": True},
    {"id": "sm_layup_turnaround", "rel": "turnlayup/034_015pickle_layup_013_008.pt", "tag": "layup-reverse", "mask": "full", "loop": False, "max_frames": 54},
    {"id": "sm_turn_hook", "rel": "turnhook/023pickle_layup_7.pt", "tag": "shoot-hook", "mask": "full", "loop": False, "max_frames": 50},
    {"id": "sm_pass_chest", "rel": "pass/004_016pickle_pass_001.pt", "tag": "pass-chest", "mask": "upper-only", "loop": False, "max_frames": 30},
    {"id": "sm_catch_ball", "rel": "catch/003_008pickle_catch_012.pt", "tag": "catch", "mask": "upper-only", "loop": False, "max_frames": 38},
    {"id": "sm_rebound_pickup", "rel": "rebound/002_025pickle_rebound_2.pt", "tag": "rebound-snatch", "mask": "full", "loop": False, "max_frames": 38},

    # === M1 新增 8 条互不重复的 BallPlay-M 光学切片（总计 28 条） ===
    {"id": "sm_dribble_pickup_run", "rel": "run/013_018pickle_pick2run_3.pt", "tag": "dribble-hesi", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 26},
    {"id": "sm_dribble_turn_right", "rel": "legturn/043_018pickle_llegturn_35.pt", "tag": "dribble-spin", "mask": "upper-only", "loop": True, "max_frames": 38, "mirror": True},
    {"id": "sm_layup_contact_finish", "rel": "turnlayup/034_015pickle_layup_013_008.pt", "tag": "rim-contact-finish", "mask": "full", "loop": False, "max_frames": 44, "mirror": True},
    {"id": "sm_turn_hook_left", "rel": "turnhook/023pickle_layup_7.pt", "tag": "shoot-hook", "mask": "full", "loop": False, "max_frames": 44, "mirror": True},
    {"id": "sm_rebound_high_snatch", "rel": "rebound/002_022pickle_rebound_11.pt", "tag": "rebound-snatch", "mask": "full", "loop": False, "max_frames": 30},
    {"id": "sm_rebound_chin_secure", "rel": "rebound/002_025pickle_rebound_10.pt", "tag": "rebound-chin", "mask": "full", "loop": False, "max_frames": 32},
    {"id": "sm_catch_high", "rel": "catch/003_008pickle_catch_020.pt", "tag": "catch", "mask": "upper-only", "loop": False, "max_frames": 30},
    {"id": "sm_pickup_loose", "rel": "pick_40/001_008pickle_pick_002.pt", "tag": "rebound-snatch", "mask": "full", "loop": False, "max_frames": 34, "focus_contact_window": True},
]

Vec3 = Tuple[float, float, float]


def clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def v_sub(a: Vec3, b: Vec3) -> Vec3:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def v_dot(a: Vec3, b: Vec3) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def v_cross(a: Vec3, b: Vec3) -> Vec3:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def v_len(a: Vec3) -> float:
    return math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])


def v_norm(a: Vec3) -> Vec3:
    l = v_len(a)
    if l < 1e-7:
        return (0.0, 1.0, 0.0)
    return (a[0] / l, a[1] / l, a[2] / l)


def v_dist(a: Vec3, b: Vec3) -> float:
    return v_len(v_sub(a, b))


def rot_x(v: Vec3, a: float) -> Vec3:
    c, s = math.cos(a), math.sin(a)
    return (v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c)


def rot_y(v: Vec3, a: float) -> Vec3:
    c, s = math.cos(a), math.sin(a)
    return (v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c)


def rot_z(v: Vec3, a: float) -> Vec3:
    c, s = math.cos(a), math.sin(a)
    return (v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2])


def inv_euler_xyz(v: Vec3, rx: float, ry: float, rz: float) -> Vec3:
    """严格 Euler('XYZ')⁻¹ = Rz(-rz) * Ry(-ry) * Rx(-rx) * v（先 Rx，再 Ry，后 Rz！）"""
    v1 = rot_x(v, -rx)
    v2 = rot_y(v1, -ry)
    return rot_z(v2, -rz)


def unwrap_shoulder_x(raw_angle: float, horiz_yz: float, prev_angle: Optional[float], lo: float, hi: float) -> float:
    raw_cands = [raw_angle - math.pi * 2, raw_angle, raw_angle + math.pi * 2]
    if prev_angle is None:
        if horiz_yz < 0.14:
            return 0.0
        if raw_angle > 1.35 and raw_angle - math.pi * 2 >= lo - 0.35:
            return clamp(raw_angle - math.pi * 2, lo, hi)
        return clamp(raw_angle, lo, hi)
    best = raw_angle
    best_score = float("inf")
    for c in raw_cands:
        out_pen = max(0.0, lo - c, c - hi)
        score = abs(c - prev_angle) + out_pen * 4.0
        if score < best_score:
            best_score = score
            best = c
    target = clamp(best, lo, hi)
    conf = clamp((horiz_yz - 0.06) / 0.22, 0.0, 1.0)
    blended = prev_angle + (target - prev_angle) * conf
    max_step = 0.56
    return clamp(prev_angle + clamp(blended - prev_angle, -max_step, max_step), lo, hi)


def load_pt_tensor_337(path: str) -> List[Tuple[float, ...]]:
    with zipfile.ZipFile(path, "r") as zf:
        data_member = next(n for n in zf.namelist() if n.endswith("/data/0") or n == "data/0")
        raw = zf.read(data_member)
    count = len(raw) // 4
    if count % 337 != 0:
        raise ValueError(f"Unexpected float count {count} (not multiple of 337) in {path}")
    flat = struct.unpack("<" + "f" * count, raw)
    n_frames = count // 337
    return [flat[i * 337 : (i + 1) * 337] for i in range(n_frames)]


def ig_to_yup(p: Vec3) -> Vec3:
    return (p[0], p[2], -p[1])


def extract_body_idx_yup(row: Tuple[float, ...], idx: int) -> Vec3:
    base = 165 + idx * 3
    return ig_to_yup((row[base], row[base + 1], row[base + 2]))


def extract_body_yup(row: Tuple[float, ...], name: str) -> Vec3:
    return extract_body_idx_yup(row, BODY_IDX[name])


def extract_fingers_q1000(row: Tuple[float, ...]) -> List[int]:
    """从 SkillMimic 53-joint 光学骨骼链提取 10 指独立弯曲度 ∈ [0..1000]（步长 5）"""
    out: List[int] = []
    for w_idx, p1_idx, p2_idx, p3_idx, is_thumb in FINGER_CHAINS:
        pw = extract_body_idx_yup(row, w_idx)
        q1 = extract_body_idx_yup(row, p1_idx)
        q2 = extract_body_idx_yup(row, p2_idx)
        q3 = extract_body_idx_yup(row, p3_idx)
        v0 = v_norm(v_sub(q1, pw))
        v1 = v_norm(v_sub(q2, q1))
        v2 = v_norm(v_sub(q3, q2))
        a0 = math.acos(clamp(v_dot(v0, v1), -1.0, 1.0))
        a1 = math.acos(clamp(v_dot(v1, v2), -1.0, 1.0))
        if is_thumb:
            curl = clamp((a1 * 0.85 + max(0.0, a0 - 0.42) * 0.45) / 1.15, 0.0, 1.0)
        else:
            curl = clamp((a1 * 0.72 + max(0.0, a0 - 0.14) * 0.48) / 1.45, 0.0, 1.0)
        out.append(int(round(curl * 200.0)) * 5)
    return out


def solve_rig_pose(row: Tuple[float, ...], stand_hip_h: float, state: dict):
    w = {name: extract_body_yup(row, name) for name in BODY_IDX}
    obj_yup = ig_to_yup((row[324], row[325], row[326]))
    raw_contact = 1 if row[336] >= 0.5 else 0

    hip_r2l = v_sub(w["L_Hip"], w["R_Hip"])
    sh_r2l = v_sub(w["L_Shoulder"], w["R_Shoulder"])
    al_x = hip_r2l[0] * 0.65 + sh_r2l[0] * 0.35
    al_z = hip_r2l[2] * 0.65 + sh_r2l[2] * 0.35
    al_len = math.hypot(al_x, al_z)
    if al_len < 1e-5:
        anat_left = (math.cos(state["heading"]), 0.0, math.sin(state["heading"]))
    else:
        anat_left = (al_x / al_len, 0.0, al_z / al_len)
    anat_right = (-anat_left[0], 0.0, -anat_left[2])
    fwd = v_norm(v_cross(anat_left, (0.0, 1.0, 0.0)))

    hips = w["Pelvis"]

    def to_local(p: Vec3) -> Vec3:
        d = v_sub(p, hips)
        return (v_dot(d, anat_right), p[1] - hips[1], v_dot(d, fwd))

    lp = {k: to_local(v) for k, v in w.items()}

    floor_y = min(w["L_Toe"][1], w["R_Toe"][1], w["L_Ankle"][1], w["R_Ankle"][1])
    hip_height = hips[1] - floor_y

    low_sp = v_norm(v_sub(lp["Spine"], lp["Pelvis"]))
    up_sp = v_norm(v_sub(lp["Chest"], lp["Spine"]))
    full_sp = v_norm(v_sub(lp["Chest"], lp["Pelvis"]))

    hip_line = v_sub(lp["R_Hip"], lp["L_Hip"])
    sh_line = v_sub(lp["R_Shoulder"], lp["L_Shoulder"])

    pelvis_pitch = math.atan2(low_sp[2], max(0.15, low_sp[1])) * 0.35
    pelvis_roll = math.atan2(hip_line[1], max(0.08, abs(hip_line[0]))) * 0.55
    pelvis_yaw = -math.atan2(hip_line[2], max(0.08, hip_line[0])) * 0.5

    total_sp_pitch = math.atan2(full_sp[2], max(0.15, full_sp[1]))
    total_sp_roll = -math.atan2(full_sp[0], max(0.15, full_sp[1]))
    upper_pitch_delta = math.atan2(up_sp[2], max(0.15, up_sp[1])) - total_sp_pitch
    sh_twist_yaw = -math.atan2(sh_line[2], max(0.08, sh_line[0])) - pelvis_yaw
    sh_tilt_roll = math.atan2(sh_line[1], max(0.08, abs(sh_line[0])))

    spine_pitch = total_sp_pitch - pelvis_pitch
    spine_yaw = sh_twist_yaw * 0.45
    spine_roll = (total_sp_roll - pelvis_roll) * 0.55
    chest_pitch = upper_pitch_delta * 0.65
    chest_yaw = sh_twist_yaw * 0.55
    chest_roll = (sh_tilt_roll - total_sp_roll) * 0.45

    head_vec = v_norm(v_sub(lp["Head"], lp["Neck"]))
    head_pitch = math.atan2(head_vec[2], max(0.15, head_vec[1])) - total_sp_pitch * 0.65
    neck_yaw = sh_twist_yaw * 0.2
    head_yaw = clamp(sh_twist_yaw * 0.15, -0.35, 0.35)

    l_clav_v = v_norm(v_sub(lp["L_Shoulder"], lp["L_Thorax"]))
    r_clav_v = v_norm(v_sub(lp["R_Shoulder"], lp["R_Thorax"]))
    l_clav_z = -math.asin(clamp(l_clav_v[1], -0.5, 0.5)) * 0.55
    r_clav_z = math.asin(clamp(r_clav_v[1], -0.5, 0.5)) * 0.55

    cx = pelvis_pitch + spine_pitch + chest_pitch
    cy = pelvis_yaw + spine_yaw + chest_yaw
    cz = pelvis_roll + spine_roll + chest_roll

    def solve_arm(sh_p: Vec3, el_p: Vec3, wr_p: Vec3, mid_p: Vec3, prev_sh_x: Optional[float], sh_x_lim, sh_z_lim):
        upper = v_norm(inv_euler_xyz(v_sub(el_p, sh_p), cx, cy, cz))
        fore = v_norm(inv_euler_xyz(v_sub(wr_p, el_p), cx, cy, cz))
        hand_dir = v_norm(inv_euler_xyz(v_sub(mid_p, wr_p), cx, cy, cz))

        horiz_yz = math.hypot(upper[2], -upper[1])
        raw_sh_x = -math.atan2(upper[2], -upper[1])
        sh_x = unwrap_shoulder_x(raw_sh_x, horiz_yz, prev_sh_x, sh_x_lim[0], sh_x_lim[1])
        sh_z = clamp(math.atan2(upper[0], max(0.12, horiz_yz)), sh_z_lim[0], sh_z_lim[1])
        bend = math.acos(clamp(v_dot(upper, fore), -1.0, 1.0))
        el_x = -bend

        fore_in_arm = inv_euler_xyz(fore, sh_x, 0.0, sh_z)
        bend_w = clamp((bend - 0.18) / 0.45, 0.0, 1.0)
        sh_y = clamp(math.atan2(fore_in_arm[0], max(0.08, fore_in_arm[2])) * bend_w, -1.25, 1.25)

        hand_in_sh = inv_euler_xyz(hand_dir, sh_x, sh_y, sh_z)
        hand_in_fore = v_norm(rot_x(hand_in_sh, -el_x))
        wr_x = clamp(math.atan2(-hand_in_fore[2], max(0.15, -hand_in_fore[1])), -1.25, 1.35)
        wr_z = clamp(math.atan2(hand_in_fore[0], max(0.15, -hand_in_fore[1])), -0.75, 0.75)
        return sh_x, sh_y, sh_z, el_x, wr_x, wr_z

    l_sh_x, l_sh_y, l_sh_z, l_el_x, l_wr_x, l_wr_z = solve_arm(
        lp["L_Shoulder"], lp["L_Elbow"], lp["L_Wrist"], lp["L_Middle1"],
        state["l_sh_x"], ANATOMY_LIMITS["lShoulderX"], ANATOMY_LIMITS["lShoulderZ"]
    )
    r_sh_x, r_sh_y, r_sh_z, r_el_x, r_wr_x, r_wr_z = solve_arm(
        lp["R_Shoulder"], lp["R_Elbow"], lp["R_Wrist"], lp["R_Middle1"],
        state["r_sh_x"], ANATOMY_LIMITS["rShoulderX"], ANATOMY_LIMITS["rShoulderZ"]
    )
    state["l_sh_x"] = l_sh_x
    state["r_sh_x"] = r_sh_x

    def solve_leg(h_p: Vec3, k_p: Vec3, a_p: Vec3, t_p: Vec3):
        thigh = v_norm(inv_euler_xyz(v_sub(k_p, h_p), pelvis_pitch, pelvis_yaw, pelvis_roll))
        shin = v_norm(inv_euler_xyz(v_sub(a_p, k_p), pelvis_pitch, pelvis_yaw, pelvis_roll))
        foot = v_norm(inv_euler_xyz(v_sub(t_p, a_p), pelvis_pitch, pelvis_yaw, pelvis_roll))

        hip_x = -math.atan2(thigh[2], max(0.12, -thigh[1]))
        hip_z = math.atan2(thigh[0], max(0.12, math.hypot(thigh[2], -thigh[1])))
        knee_x = math.acos(clamp(v_dot(thigh, shin), -1.0, 1.0))
        ankle_x = clamp(math.asin(clamp(v_dot(foot, shin), -0.9, 0.9)) - 0.36, -0.85, 0.95)
        return hip_x, hip_z, knee_x, ankle_x

    l_hip_x, l_hip_z, l_knee_x, l_ankle_x = solve_leg(lp["L_Hip"], lp["L_Knee"], lp["L_Ankle"], lp["L_Toe"])
    r_hip_x, r_hip_z, r_knee_x, r_ankle_x = solve_leg(lp["R_Hip"], lp["R_Knee"], lp["R_Ankle"], lp["R_Toe"])

    pose: Dict[str, float] = {
        "pelvisX": clamp((lp["Pelvis"][0] - (lp["L_Ankle"][0] + lp["R_Ankle"][0]) * 0.5) * 0.45, -0.35, 0.35),
        "pelvisY": clamp(hip_height - stand_hip_h, -0.42, 0.28),
        "pelvisPitch": pelvis_pitch,
        "pelvisRoll": pelvis_roll,
        "pelvisYaw": pelvis_yaw,
        "spinePitch": spine_pitch,
        "spineYaw": spine_yaw,
        "spineRoll": spine_roll,
        "chestPitch": chest_pitch,
        "chestYaw": chest_yaw,
        "chestRoll": chest_roll,
        "neckYaw": neck_yaw,
        "headPitch": head_pitch,
        "headYaw": head_yaw,
        "lClavicleZ": l_clav_z,
        "rClavicleZ": r_clav_z,
        "lShoulderX": l_sh_x,
        "lShoulderY": l_sh_y,
        "lShoulderZ": l_sh_z,
        "lElbowX": l_el_x,
        "lWristX": l_wr_x,
        "lWristZ": l_wr_z,
        "rShoulderX": r_sh_x,
        "rShoulderY": r_sh_y,
        "rShoulderZ": r_sh_z,
        "rElbowX": r_el_x,
        "rWristX": r_wr_x,
        "rWristZ": r_wr_z,
        "lHipX": l_hip_x,
        "lHipZ": l_hip_z,
        "lKneeX": l_knee_x,
        "lAnkleX": l_ankle_x,
        "rHipX": r_hip_x,
        "rHipZ": r_hip_z,
        "rKneeX": r_knee_x,
        "rAnkleX": r_ankle_x,
    }

    for k in POSE_KEYS:
        lo, hi = ANATOMY_LIMITS[k]
        val = pose[k]
        pose[k] = clamp(val, lo, hi) if math.isfinite(val) else 0.0

    d_ball_l = min(v_dist(obj_yup, w["L_Wrist"]), v_dist(obj_yup, w["L_Middle1"]))
    d_ball_r = min(v_dist(obj_yup, w["R_Wrist"]), v_dist(obj_yup, w["R_Middle1"]))
    state["heading"] = math.atan2(anat_left[2], anat_left[0])

    return {
        "pose": pose,
        "fingers": extract_fingers_q1000(row),
        "ball_y": obj_yup[1],
        "raw_contact": raw_contact,
        "d_ball_l": d_ball_l,
        "d_ball_r": d_ball_r,
        "l_toe": w["L_Toe"],
        "r_toe": w["R_Toe"],
        "hips": hips,
        "anat_right": anat_right,
        "fwd": fwd,
    }


def mirror_pose_lr(p: Dict[str, float]) -> Dict[str, float]:
    m = dict(p)
    m["pelvisX"] = -p["pelvisX"]
    m["pelvisRoll"] = -p["pelvisRoll"]
    m["pelvisYaw"] = -p["pelvisYaw"]
    m["spineYaw"] = -p["spineYaw"]
    m["spineRoll"] = -p["spineRoll"]
    m["chestYaw"] = -p["chestYaw"]
    m["chestRoll"] = -p["chestRoll"]
    m["neckYaw"] = -p["neckYaw"]
    m["headYaw"] = -p["headYaw"]

    m["lClavicleZ"], m["rClavicleZ"] = -p["rClavicleZ"], -p["lClavicleZ"]
    m["lShoulderX"], m["rShoulderX"] = p["rShoulderX"], p["lShoulderX"]
    m["lShoulderY"], m["rShoulderY"] = -p["rShoulderY"], -p["lShoulderY"]
    m["lShoulderZ"], m["rShoulderZ"] = -p["rShoulderZ"], -p["lShoulderZ"]
    m["lElbowX"], m["rElbowX"] = p["rElbowX"], p["lElbowX"]
    m["lWristX"], m["rWristX"] = p["rWristX"], p["lWristX"]
    m["lWristZ"], m["rWristZ"] = -p["rWristZ"], -p["lWristZ"]

    m["lHipX"], m["rHipX"] = p["rHipX"], p["lHipX"]
    m["lHipZ"], m["rHipZ"] = -p["rHipZ"], -p["lHipZ"]
    m["lKneeX"], m["rKneeX"] = p["rKneeX"], p["lKneeX"]
    m["lAnkleX"], m["rAnkleX"] = p["rAnkleX"], p["lAnkleX"]
    return m


def mirror_fingers_lr(f: List[int]) -> List[int]:
    return [f[5], f[6], f[7], f[8], f[9], f[0], f[1], f[2], f[3], f[4]]


def slice_single_bounce_cycle(rows_30fps: List[Tuple[float, ...]], src_indices: List[int]):
    """从多拍运球中截取以真实触地谷底为正中心（t=0.50）的单拍循环窗口，与 24Hz 物理球 1:1 锁相！"""
    n = len(rows_30fps)
    if n < 12:
        return rows_30fps, src_indices
    ball_ys = [rows_30fps[i][326] for i in range(n)]  # Z-up height
    troughs = []
    for i in range(2, n - 2):
        if ball_ys[i] < 0.28 and ball_ys[i] <= ball_ys[i - 1] and ball_ys[i] <= ball_ys[i + 1]:
            if not troughs or i - troughs[-1] >= 8:
                troughs.append(i)
    if not troughs:
        return rows_30fps, src_indices

    mid_trough = min(troughs, key=lambda idx: abs(idx - n * 0.5))
    if len(troughs) >= 2:
        gaps = [troughs[k + 1] - troughs[k] for k in range(len(troughs) - 1)]
        half_span = clamp(int(round(min(gaps) * 0.5)), 7, 13)
    else:
        half_span = 9

    max_sym_half = min(half_span, mid_trough, n - 1 - mid_trough)
    if max_sym_half < 5:
        return rows_30fps, src_indices
    lo = mid_trough - max_sym_half
    hi = mid_trough + max_sym_half + 1
    return rows_30fps[lo:hi], src_indices[lo:hi]


def slice_contact_pickup_window(rows_30fps: List[Tuple[float, ...]], src_indices: List[int], target_len: int):
    """围绕首次接触触球帧截取紧凑的地板球拾取动作窗，避免超长闲置前摇。"""
    n = len(rows_30fps)
    if n <= target_len:
        return rows_30fps, src_indices
    first_contact = next((i for i, r in enumerate(rows_30fps) if r[336] >= 0.5), n // 2)
    lo = max(0, min(n - target_len, first_contact - int(target_len * 0.42)))
    hi = min(n, lo + target_len)
    return rows_30fps[lo:hi], src_indices[lo:hi]


def synthesize_anatomical_fingers(
    poses: List[Dict[str, float]],
    contact_masks: List[int],
    release_t: Optional[float],
    action_tag: str,
) -> List[List[int]]:
    """当原始 .pt 无手套静态手部数据时，按接触图/压腕/出手相位合成 10 指真实生物力学弯曲度 ∈ [0..1000]。"""
    n = len(poses)
    is_shot = action_tag.startswith("shoot-") or action_tag.startswith("layup-")
    out: List[List[int]] = []
    for i in range(n):
        t = i / max(1, n - 1)
        m = contact_masks[i]
        l_ball = bool(m & CONTACT_L_HAND_BALL)
        r_ball = bool(m & CONTACT_R_HAND_BALL)
        p = poses[i]
        l_wr = clamp(p["lWristX"], -1.0, 1.2)
        r_wr = clamp(p["rWristX"], -1.0, 1.2)

        def hand_curls(has_ball: bool, wrist_x: float, is_shooting_hand: bool) -> List[int]:
            if has_ball:
                # 托球/控球时五指自然张开包覆 0.19m 篮球表面
                base = [360, 290, 275, 315, 355]
                wr_mod = int(round(clamp(wrist_x * 95.0, -70.0, 95.0)))
                vals = [v + wr_mod for v in base]
            elif is_shot and is_shooting_hand and release_t is not None and t >= release_t:
                # 出手鹅颈拨指：食指/中指最后压指，大拇指微展
                dt_rel = clamp((t - release_t) / 0.25, 0.0, 1.0)
                vals = [
                    240 + int(dt_rel * 110),
                    340 + int(dt_rel * 380),
                    360 + int(dt_rel * 410),
                    310 + int(dt_rel * 270),
                    280 + int(dt_rel * 220),
                ]
            else:
                # 自然运动微曲姿态
                wr_mod = int(round(clamp(wrist_x * 65.0, -50.0, 75.0)))
                vals = [260 + wr_mod, 240 + wr_mod, 270 + wr_mod, 310 + wr_mod, 345 + wr_mod]
            return [int(round(clamp(v, 0, 1000) / 5.0)) * 5 for v in vals]

        l_c = hand_curls(l_ball, l_wr, False)
        r_c = hand_curls(r_ball, r_wr, True)
        out.append(l_c + r_c)
    return out


def compile_clip(spec: dict, source_dir: str) -> dict:
    abs_path = os.path.join(source_dir, spec["rel"])
    rows = load_pt_tensor_337(abs_path)
    total_src = len(rows)
    stride = max(1, SOURCE_FPS // TARGET_FPS)
    step_indices = list(range(0, total_src, stride))
    step_rows = [rows[i] for i in step_indices]

    if spec.get("single_bounce_cycle"):
        step_rows, step_indices = slice_single_bounce_cycle(step_rows, step_indices)
    elif spec.get("focus_contact_window"):
        step_rows, step_indices = slice_contact_pickup_window(
            step_rows, step_indices, spec.get("max_frames", 40)
        )

    max_f = spec.get("max_frames", 60)
    if len(step_rows) > max_f:
        picked_rows = []
        picked_idx = []
        for i in range(max_f):
            k = int(round(i * (len(step_rows) - 1) / max(1, max_f - 1)))
            picked_rows.append(step_rows[k])
            picked_idx.append(step_indices[k])
        step_rows = picked_rows
        step_indices = picked_idx

    hip_hs = []
    for row in step_rows:
        hips = extract_body_yup(row, "Pelvis")
        floor_y = min(
            extract_body_yup(row, "L_Toe")[1],
            extract_body_yup(row, "R_Toe")[1],
            extract_body_yup(row, "L_Ankle")[1],
            extract_body_yup(row, "R_Ankle")[1],
        )
        hip_hs.append(hips[1] - floor_y)
    hip_hs.sort()
    stand_h = clamp(hip_hs[int(len(hip_hs) * 0.85)] if hip_hs else 0.88, 0.72, 1.05)

    solve_state = {"heading": 0.0, "l_sh_x": None, "r_sh_x": None}
    solved_frames = [solve_rig_pose(row, stand_h, solve_state) for row in step_rows]

    n = len(solved_frames)
    mirror = bool(spec.get("mirror", False))
    poses = [mirror_pose_lr(s["pose"]) if mirror else dict(s["pose"]) for s in solved_frames]
    fingers_frames = [
        mirror_fingers_lr(s["fingers"]) if mirror else list(s["fingers"]) for s in solved_frames
    ]

    if spec["loop"] and n >= 10:
        bl = max(2, int(n * 0.12))
        for i in range(bl):
            idx = n - bl + i
            alpha = 0.5 - 0.5 * math.cos(((i + 1) / (bl + 1)) * math.pi)
            for k in POSE_KEYS:
                poses[idx][k] = poses[idx][k] * (1.0 - alpha) + poses[0][k] * alpha
            for j in range(10):
                fv = fingers_frames[idx][j] * (1.0 - alpha) + fingers_frames[0][j] * alpha
                fingers_frames[idx][j] = int(round(clamp(fv, 0.0, 1000.0) / 5.0)) * 5

    # 单帧肩角护栏（<= 0.58 rad）
    for i in range(1, n):
        for sh_key in ("lShoulderX", "rShoulderX"):
            lo, hi = ANATOMY_LIMITS[sh_key]
            d = poses[i][sh_key] - poses[i - 1][sh_key]
            if abs(d) > 0.58:
                poses[i][sh_key] = clamp(poses[i - 1][sh_key] + math.copysign(0.58, d), lo, hi)

    min_toe_y = min(min(s["l_toe"][1], s["r_toe"][1]) for s in solved_frames)
    contact_masks: List[int] = []
    root_vel_q1000: List[int] = []
    root_traj_mm: List[int] = []
    bounce_ts: List[float] = []
    release_t: Optional[float] = None
    gather_t: Optional[float] = None
    peak_jump_lift = -99.0
    peak_jump_idx = 0
    speed_sum = 0.0
    prev_in_hand = False

    # 预先缓存 60Hz 源帧骨盆位置，供精确局部根速度与 +200/+400/+600ms 未来轨迹查询
    src_hips = [extract_body_yup(r, "Pelvis") for r in rows]
    traj_src_offsets = [12, 24, 36]  # +200ms, +400ms, +600ms @ 60fps

    for i, s in enumerate(solved_frames):
        prev = solved_frames[max(0, i - 1)]
        eff_dt = (
            max(1, step_indices[i] - step_indices[max(0, i - 1)]) / float(SOURCE_FPS)
            if i > 0
            else (1.0 / TARGET_FPS)
        )
        l_spd = math.hypot(s["l_toe"][0] - prev["l_toe"][0], s["l_toe"][2] - prev["l_toe"][2]) / eff_dt
        r_spd = math.hypot(s["r_toe"][0] - prev["r_toe"][0], s["r_toe"][2] - prev["r_toe"][2]) / eff_dt
        h_spd = math.hypot(s["hips"][0] - prev["hips"][0], s["hips"][2] - prev["hips"][2]) / eff_dt
        if i > 0:
            speed_sum += h_spd

        d_l = s["d_ball_r"] if mirror else s["d_ball_l"]
        d_r = s["d_ball_l"] if mirror else s["d_ball_r"]
        l_hand_hit = (s["raw_contact"] == 1 and d_l < 0.28) or d_l < 0.22
        r_hand_hit = (s["raw_contact"] == 1 and d_r < 0.28) or d_r < 0.22
        ball_floor = s["ball_y"] <= 0.215

        l_toe_y = s["r_toe"][1] if mirror else s["l_toe"][1]
        r_toe_y = s["l_toe"][1] if mirror else s["r_toe"][1]
        l_f_spd = r_spd if mirror else l_spd
        r_f_spd = l_spd if mirror else r_spd
        l_foot = (l_toe_y - min_toe_y) < 0.065 and l_f_spd < 0.72
        r_foot = (r_toe_y - min_toe_y) < 0.065 and r_f_spd < 0.72

        mask = 0
        if l_hand_hit:
            mask |= CONTACT_L_HAND_BALL
        if r_hand_hit:
            mask |= CONTACT_R_HAND_BALL
        if ball_floor:
            mask |= CONTACT_BALL_FLOOR
        if l_foot:
            mask |= CONTACT_L_FOOT_FLOOR
        if r_foot:
            mask |= CONTACT_R_FOOT_FLOOR
        contact_masks.append(mask)

        t_norm = i / max(1, n - 1)
        if 0 < i < n - 1:
            if s["ball_y"] < 0.26 and s["ball_y"] <= solved_frames[i - 1]["ball_y"] and s["ball_y"] <= solved_frames[i + 1]["ball_y"]:
                if not bounce_ts or t_norm - bounce_ts[-1] > 0.14:
                    bounce_ts.append(round(t_norm, 3))

        in_hand = l_hand_hit or r_hand_hit
        if l_hand_hit and r_hand_hit and gather_t is None and t_norm > 0.12:
            gather_t = round(t_norm, 3)
        if prev_in_hand and not in_hand and s["ball_y"] > 1.35 and release_t is None:
            release_t = round(t_norm, 3)
        prev_in_hand = in_hand

        abs_jump_lift = s["hips"][1] - min_toe_y - stand_h
        if abs_jump_lift > peak_jump_lift:
            peak_jump_lift = abs_jump_lift
            peak_jump_idx = i

        # 局部朝向系根速度 rootVelQ1000: [vx, vy, vz] ×1000 (m/s, 步长 10)
        src_i = step_indices[i]
        src_prev = max(0, src_i - 2)
        src_next = min(total_src - 1, src_i + 2)
        dt_span = max(1, src_next - src_prev) / float(SOURCE_FPS)
        d_w = v_sub(src_hips[src_next], src_hips[src_prev])
        vx = clamp(v_dot(d_w, s["anat_right"]) / dt_span, -8.0, 8.0)
        vy = clamp(d_w[1] / dt_span, -8.0, 8.0)
        vz = clamp(v_dot(d_w, s["fwd"]) / dt_span, -8.0, 8.0)
        if mirror:
            vx = -vx
        root_vel_q1000.extend([
            int(round(vx * 100.0)) * 10,
            int(round(vy * 100.0)) * 10,
            int(round(vz * 100.0)) * 10,
        ])

        # 未来根位移轨迹 rootTrajMm: [dx200, dz200, dx400, dz400, dx600, dz600] (mm, 步长 5mm)
        cur_h = src_hips[src_i]
        for off in traj_src_offsets:
            fut_i = min(total_src - 1, src_i + off)
            df = v_sub(src_hips[fut_i], cur_h)
            dx_mm = v_dot(df, s["anat_right"]) * 1000.0
            dz_mm = v_dot(df, s["fwd"]) * 1000.0
            if mirror:
                dx_mm = -dx_mm
            root_traj_mm.extend([
                int(round(clamp(dx_mm, -6000.0, 6000.0) / 5.0)) * 5,
                int(round(clamp(dz_mm, -6000.0, 6000.0) / 5.0)) * 5,
            ])

    # 若光学原片未戴数据手套（10 指全程方差极低），平滑融合基于 contactMask/releaseT/wristX 的解剖拨指曲线
    max_finger_range = max(
        max(fr[j] for fr in fingers_frames) - min(fr[j] for fr in fingers_frames)
        for j in range(10)
    )
    if max_finger_range < 40:
        synth = synthesize_anatomical_fingers(poses, contact_masks, release_t, spec["tag"])
        for i in range(n):
            for j in range(10):
                blended = fingers_frames[i][j] * 0.25 + synth[i][j] * 0.75
                fingers_frames[i][j] = int(round(clamp(blended, 0.0, 1000.0) / 5.0)) * 5

    finger_q1000: List[int] = []
    for fr in fingers_frames:
        for val in fr:
            finger_q1000.append(int(clamp(round(val), 0, 1000)))

    pose_q1000: List[int] = []
    for p in poses:
        for k in POSE_KEYS:
            lo, hi = ANATOMY_LIMITS[k]
            pose_q1000.append(int(round(clamp(p[k], lo, hi) * 1000)))

    def to_pose6(p: Dict[str, float]) -> List[float]:
        return [
            round(p["pelvisY"], 3),
            round(p["spinePitch"], 3),
            round(p["rShoulderX"], 3),
            round(p["rElbowX"], 3),
            round(p["lHipX"], 3),
            round(p["rHipX"], 3),
        ]

    events: dict = {}
    if bounce_ts:
        events["ballBounceT"] = bounce_ts
    if gather_t is not None:
        events["gatherT"] = gather_t
    if release_t is not None:
        events["releaseT"] = release_t
    if peak_jump_lift > 0.12:
        events["peakJumpT"] = round(peak_jump_idx / max(1, n - 1), 3)

    return {
        "id": spec["id"],
        "source": "skillmimic-ballplay-m",
        "actionTag": spec["tag"],
        "fps": TARGET_FPS,
        "frameCount": n,
        "loop": spec["loop"],
        "defaultMask": spec["mask"],
        "poseQ1000": pose_q1000,
        "rootVelQ1000": root_vel_q1000,
        "rootTrajMm": root_traj_mm,
        "fingerQ1000": finger_q1000,
        "contactMask": contact_masks,
        "events": events,
        "stgSignature": {
            "startPose6": to_pose6(poses[0]),
            "endPose6": to_pose6(poses[-1]),
            "avgSpeedMps": round(speed_sum / max(1, n - 1), 2),
        },
    }


def main():
    parser = argparse.ArgumentParser(
        description="Compile SkillMimic BallPlay-M (.pt) mocap tensors into public/assets/mocap/ballplay_clips.json (v2)."
    )
    parser.add_argument(
        "--source-dir",
        default=DEFAULT_SOURCE_DIR,
        help="Path to SkillMimic BallPlay-M motion directory (or set SKILLMIMIC_DIR env var).",
    )
    parser.add_argument(
        "--out",
        default=OUTPUT_PATH,
        help="Output JSON path (default: public/assets/mocap/ballplay_clips.json).",
    )
    args = parser.parse_args()

    if not os.path.isdir(args.source_dir):
        print(
            f"[compile_skillmimic_mocap] Source directory not found: {args.source_dir}\n"
            f"Usage: python3 scripts/compile_skillmimic_mocap.py --source-dir <path/to/BallPlay-M>\n"
            f"   or: SKILLMIMIC_DIR=<path/to/BallPlay-M> python3 scripts/compile_skillmimic_mocap.py",
            file=sys.stderr,
        )
        sys.exit(1)

    clips: Dict[str, dict] = {}
    total_frames = 0
    for spec in CURATED_BALLPLAY:
        compiled = compile_clip(spec, args.source_dir)
        clips[compiled["id"]] = compiled
        total_frames += compiled["frameCount"]
        c_l = sum(1 for m in compiled["contactMask"] if m & CONTACT_L_HAND_BALL)
        c_r = sum(1 for m in compiled["contactMask"] if m & CONTACT_R_HAND_BALL)
        f_min = min(compiled["fingerQ1000"])
        f_max = max(compiled["fingerQ1000"])
        print(
            f"  ✓ {compiled['id']:26s} frames={compiled['frameCount']:2d} "
            f"spd={compiled['stgSignature']['avgSpeedMps']:4.2f} "
            f"L={c_l:2d} R={c_r:2d} fingers=[{f_min:3d},{f_max:4d}] "
            f"events={json.dumps(compiled['events'])}"
        )

    library = {
        "schemaVersion": 2,
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "source": "skillmimic-ballplay-m",
        "channels": POSE_KEYS,
        "clips": clips,
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    raw_json = json.dumps(library, separators=(",", ":"))
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(raw_json)
    gz_bytes = len(gzip.compress(raw_json.encode("utf-8"), compresslevel=9))
    print(
        f"\n[compile_skillmimic_mocap] Compiled {len(clips)} BallPlay-M optical mocap clips "
        f"({total_frames} frames, {total_frames / TARGET_FPS:.1f}s) -> "
        f"{args.out} ({len(raw_json)/1024:.1f} KB raw, {gz_bytes/1024:.1f} KB gzip)"
    )


if __name__ == "__main__":
    main()
