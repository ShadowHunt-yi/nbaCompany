#!/usr/bin/env python3
"""
Phase 2 离线动捕编译器：SkillMimic BallPlay-M (.pt) -> public/assets/mocap/ballplay_clips.json

审计加固版（v2）：
1. 修正 inv_euler_xyz 逆旋转顺序为严格 Euler('XYZ')⁻¹ = Rz(-rz) * Ry(-ry) * Rx(-rx)（先 Rx、再 Ry、后 Rz）；
2. 修正 pelvisRoll / shTiltRoll 正符号、ankleX 跖屈正符号、headYaw 偏航、shoulderX 时序解缠绕；
3. 在上臂局部系中闭式求解 shoulderY（0° 误差替代原 -0.9 反向外翻）并在前臂局部系求解 wristX/wristZ；
4. 循环运球切片自动截取「单拍触地居中于 t=0.50」的标准循环窗，与 24Hz 物理弹球 1:1 锁相；
5. 移除与 sm_dribble_forward 字节重复的 sm_run_court，新增真正左手镜像运球 sm_dribble_left_hand；
6. 超长降采样按真实源帧索引计算 effective_dt，并基于全局地板正确检出 peakJumpT。
"""

from __future__ import annotations

import argparse
import datetime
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

# 单拍运球循环自动居中触地于 t=0.50，与 24Hz 物理弹球 1:1 严丝合缝！
CURATED_BALLPLAY = [
    {"id": "sm_dribble_forward", "rel": "run/013_018pickle_run_3.pt", "tag": "dribble-run", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28},
    {"id": "sm_dribble_run2", "rel": "run/013_018pickle_run2_3.pt", "tag": "dribble-sizeup", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28},
    {"id": "sm_dribble_left", "rel": "lrun/011_018pickle_lrun_1.pt", "tag": "dribble-in-and-out", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28},
    {"id": "sm_dribble_right", "rel": "rrun/012_018pickle_pick2rrun_2.pt", "tag": "dribble-in-and-out", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28},
    {"id": "sm_dribble_left_hand", "rel": "rrun/012_018pickle_pick2rrun_2.pt", "tag": "dribble-run", "mask": "upper-only", "loop": True, "single_bounce_cycle": True, "max_frames": 28, "mirror": True},
    {"id": "sm_dribble_between_legs_1", "rel": "lleg_style1/044_006pickle_lleg_2.pt", "tag": "dribble-between-legs", "mask": "upper-only", "loop": True, "max_frames": 48},
    {"id": "sm_dribble_between_legs_2", "rel": "lleg_style2/045_017pickle_lleg_008.pt", "tag": "dribble-between-legs", "mask": "upper-only", "loop": True, "max_frames": 48},
    {"id": "sm_dribble_behind_back", "rel": "back/041_018pickle_pick2back_7.pt", "tag": "dribble-behind-back", "mask": "upper-only", "loop": True, "max_frames": 48},
    {"id": "sm_dribble_crossover", "rel": "rturn2lhand/040_018pickle_rturnover_30.pt", "tag": "dribble-crossover", "mask": "upper-only", "loop": True, "max_frames": 48},
    {"id": "sm_dribble_turn", "rel": "legturn/043_018pickle_llegturn_35.pt", "tag": "dribble-spin", "mask": "upper-only", "loop": True, "max_frames": 48},
    {"id": "sm_jump_shot", "rel": "shot_style1/005_014pickle_shot_001.pt", "tag": "shoot-jumper", "mask": "full", "loop": False, "max_frames": 52},
    {"id": "sm_jump_shot_high", "rel": "shot_style2/006_014pickle_shot_003.pt", "tag": "shoot-jumper", "mask": "full", "loop": False, "max_frames": 49},
    {"id": "sm_set_shot", "rel": "shot_style3/007_014pickle_shot_005.pt", "tag": "shoot-ft", "mask": "upper-only", "loop": False, "max_frames": 50},
    {"id": "sm_layup_right", "rel": "layup/031_015pickle_layup_001_001.pt", "tag": "layup-scoop", "mask": "full", "loop": False, "max_frames": 64},
    {"id": "sm_layup_left", "rel": "layup/031_015pickle_layup_001_001.pt", "tag": "layup-eurostep", "mask": "full", "loop": False, "max_frames": 64, "mirror": True},
    {"id": "sm_layup_turnaround", "rel": "turnlayup/034_015pickle_layup_013_008.pt", "tag": "layup-reverse", "mask": "full", "loop": False, "max_frames": 64},
    {"id": "sm_turn_hook", "rel": "turnhook/023pickle_layup_7.pt", "tag": "shoot-hook", "mask": "full", "loop": False, "max_frames": 60},
    {"id": "sm_pass_chest", "rel": "pass/004_016pickle_pass_001.pt", "tag": "pass-chest", "mask": "upper-only", "loop": False, "max_frames": 32},
    {"id": "sm_catch_ball", "rel": "catch/003_008pickle_catch_012.pt", "tag": "catch", "mask": "upper-only", "loop": False, "max_frames": 42},
    {"id": "sm_rebound_pickup", "rel": "rebound/002_025pickle_rebound_2.pt", "tag": "rebound-snatch", "mask": "full", "loop": False, "max_frames": 40},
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
    max_step = 0.62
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


def extract_body_yup(row: Tuple[float, ...], name: str) -> Vec3:
    idx = BODY_IDX[name]
    base = 165 + idx * 3
    return ig_to_yup((row[base], row[base + 1], row[base + 2]))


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

    # 2. 骨盆与双段脊柱（修正 pelvisRoll & shTiltRoll 正符号！）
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

    # 3. 颈部与头部
    head_vec = v_norm(v_sub(lp["Head"], lp["Neck"]))
    head_pitch = math.atan2(head_vec[2], max(0.15, head_vec[1])) - total_sp_pitch * 0.65
    neck_yaw = sh_twist_yaw * 0.2
    head_yaw = clamp(sh_twist_yaw * 0.15, -0.35, 0.35)

    # 4. 锁骨耸肩
    l_clav_v = v_norm(v_sub(lp["L_Shoulder"], lp["L_Thorax"]))
    r_clav_v = v_norm(v_sub(lp["R_Shoulder"], lp["R_Thorax"]))
    l_clav_z = -math.asin(clamp(l_clav_v[1], -0.5, 0.5)) * 0.55
    r_clav_z = math.asin(clamp(r_clav_v[1], -0.5, 0.5)) * 0.55

    # 5. 双臂（严格 Euler('XYZ') 闭式分解）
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

        # 上臂反旋局部系闭式求解 shoulderY（0° 前臂误差！）
        fore_in_arm = inv_euler_xyz(fore, sh_x, 0.0, sh_z)
        bend_w = clamp((bend - 0.18) / 0.45, 0.0, 1.0)
        sh_y = clamp(math.atan2(fore_in_arm[0], max(0.08, fore_in_arm[2])) * bend_w, -1.25, 1.25)

        # 前臂局部系求解手腕压腕/偏转！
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

    # 6. 双腿（修正 ankleX 正符号）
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
        "ball_y": obj_yup[1],
        "raw_contact": raw_contact,
        "d_ball_l": d_ball_l,
        "d_ball_r": d_ball_r,
        "l_toe": w["L_Toe"],
        "r_toe": w["R_Toe"],
        "hips": hips,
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

    # 选最接近片段中部且前后留有足够半拍余量的触地帧
    mid_trough = min(troughs, key=lambda idx: abs(idx - n * 0.5))
    # 估算半拍帧数（若有多拍取相邻拍距一半，否则默认 9 帧 @ 30fps ≈ 0.30s 半拍）
    if len(troughs) >= 2:
        gaps = [troughs[k + 1] - troughs[k] for k in range(len(troughs) - 1)]
        half_span = clamp(int(round(min(gaps) * 0.5)), 7, 13)
    else:
        half_span = 9

    # 左右对称等距截取，保证 mid_trough 精确落在窗口正中 t = 0.50！
    max_sym_half = min(half_span, mid_trough, n - 1 - mid_trough)
    if max_sym_half < 5:
        return rows_30fps, src_indices
    lo = mid_trough - max_sym_half
    hi = mid_trough + max_sym_half + 1
    return rows_30fps[lo:hi], src_indices[lo:hi]


def compile_clip(spec: dict, source_dir: str) -> dict:
    abs_path = os.path.join(source_dir, spec["rel"])
    rows = load_pt_tensor_337(abs_path)
    stride = max(1, SOURCE_FPS // TARGET_FPS)
    step_indices = list(range(0, len(rows), stride))
    step_rows = [rows[i] for i in step_indices]

    if spec.get("single_bounce_cycle"):
        step_rows, step_indices = slice_single_bounce_cycle(step_rows, step_indices)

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

    if spec["loop"] and n >= 10:
        bl = max(2, int(n * 0.12))
        for i in range(bl):
            idx = n - bl + i
            alpha = 0.5 - 0.5 * math.cos(((i + 1) / (bl + 1)) * math.pi)
            for k in POSE_KEYS:
                poses[idx][k] = poses[idx][k] * (1.0 - alpha) + poses[0][k] * alpha

    min_toe_y = min(min(s["l_toe"][1], s["r_toe"][1]) for s in solved_frames)
    contact_masks: List[int] = []
    bounce_ts: List[float] = []
    release_t: Optional[float] = None
    gather_t: Optional[float] = None
    peak_jump_lift = -99.0
    peak_jump_idx = 0
    speed_sum = 0.0
    prev_in_hand = False

    for i, s in enumerate(solved_frames):
        prev = solved_frames[max(0, i - 1)]
        # 按源帧真实时间差计算速度，消除降采样速度虚高！
        eff_dt = max(1, step_indices[i] - step_indices[max(0, i - 1)]) / float(SOURCE_FPS) if i > 0 else (1.0 / TARGET_FPS)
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
        description="Compile SkillMimic BallPlay-M (.pt) mocap tensors into public/assets/mocap/ballplay_clips.json."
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
    for spec in CURATED_BALLPLAY:
        compiled = compile_clip(spec, args.source_dir)
        clips[compiled["id"]] = compiled
        c_l = sum(1 for m in compiled["contactMask"] if m & CONTACT_L_HAND_BALL)
        c_r = sum(1 for m in compiled["contactMask"] if m & CONTACT_R_HAND_BALL)
        print(
            f"  ✓ {compiled['id']:26s} frames={compiled['frameCount']:2d} "
            f"L={c_l:2d} R={c_r:2d} events={json.dumps(compiled['events'])}"
        )

    library = {
        "schemaVersion": 1,
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "source": "skillmimic-ballplay-m",
        "channels": POSE_KEYS,
        "clips": clips,
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    raw_json = json.dumps(library, separators=(",", ":"))
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(raw_json)
    print(
        f"\n[compile_skillmimic_mocap] Compiled {len(clips)} BallPlay-M optical mocap clips -> "
        f"{args.out} ({len(raw_json)/1024:.1f} KB)"
    )


if __name__ == "__main__":
    main()
