#!/usr/bin/env python3
"""Copy a UF2 image to the Adafruit UF2 bootloader drive, entering it with a 1200-baud touch when a port is given."""

import argparse
import getpass
import glob
import os
import shutil
import sys
import time

import serial

TOUCH_BAUD = 1200
DRIVE_TIMEOUT_S = 20


def find_drive():
    user = getpass.getuser()
    for root in (f"/media/{user}", f"/run/media/{user}"):
        for info in glob.glob(f"{root}/*/INFO_UF2.TXT"):
            return os.path.dirname(info)
    return None


def touch_reset(port):
    try:
        with serial.Serial(port, TOUCH_BAUD) as ser:
            ser.dtr = False
    except OSError:
        pass


def wait_for_drive():
    deadline = time.time() + DRIVE_TIMEOUT_S
    while time.time() < deadline:
        drive = find_drive()
        if drive:
            return drive
        time.sleep(0.25)
    sys.exit("No UF2 drive found. Double-tap the reset button, then run this again.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image")
    parser.add_argument("--port")
    args = parser.parse_args()

    if not find_drive() and args.port:
        touch_reset(args.port)
    drive = wait_for_drive()
    print(f"Copying to {drive}")
    try:
        shutil.copyfile(args.image, os.path.join(drive, "firmware.uf2"))
        os.sync()
    except OSError:
        pass  # the bootloader resets as soon as the last block is written
    print("Done")


if __name__ == "__main__":
    main()
