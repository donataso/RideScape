# RideScape - indoor bike trainer
# Copyright (C) 2026 Donatas Olsevičius
# SPDX-License-Identifier: AGPL-3.0-or-later

DOCKER = docker run --rm -i $$([ -t 0 ] && echo -t) -v "$(CURDIR)":/app -w /app -u $(shell id -u):$(shell id -g) -v ridescape-home:/home/node -e HOME=/home/node

NCS_ANT ?= $(HOME)/ncs/ant
NCS_VERSION = v3.2.4
WEST = nrfutil toolchain-manager launch --ncs-version $(NCS_VERSION) -- west

HR_DIR = $(CURDIR)/hr-proxy
HR_BUILD = $(CURDIR)/.build/hr-proxy
HR_PKG = $(HR_BUILD)/ant_hrm_bridge_dfu.zip
DFU_PORT = $(firstword $(wildcard /dev/serial/by-id/*Open_DFU_Bootloader*))

FW_DIR = $(CURDIR)/firmware
FW_BUILD = $(CURDIR)/.build/firmware$(if $(filter true,$(DEBUG)),-debug)
FW_DEBUG_CONF = $(if $(filter true,$(DEBUG)),-- -Dfirmware_EXTRA_CONF_FILE=$(FW_DIR)/debug.conf)
FW_APP_BUILD = $(FW_BUILD)/firmware
FW_PORT = $(firstword $(wildcard /dev/serial/by-id/*RideScape*))
FW_TEST_BUILD = $(CURDIR)/.build/firmware-test
FW_TIDY_DB = $(CURDIR)/.build/firmware-tidy
FW_SOURCES = $(shell find $(FW_DIR)/src $(FW_DIR)/lib $(FW_DIR)/tests -name '*.c' -o -name '*.h' | grep -v font_data.c)
FW_MAX_LINE_LENGTH = 240

# Clang's own warnings are dropped, its errors are not.
TIDY_FILTER = awk '/^([^[:space:]].*: )?(error|warning): .*\[.*\]$$/ { keep = ($$0 !~ /clang-diagnostic/ || $$0 ~ /clang-diagnostic-error/); if (keep) found = 1 } keep { print } END { exit found }'

.PHONY: install dev build test lint lint-fix web-test web-lint web-lint-fix notice notice-check hr-proxy hr-proxy-flash \
	firmware firmware-flash firmware-test firmware-format firmware-format-check firmware-tidy firmware-lint

install:
	$(DOCKER) node:22-alpine npm install

dev:
	$(DOCKER) -p 5173:5173 -e DEBUG=true node:22-alpine npm run dev

build:
	$(DOCKER) node:22-alpine npm run build

test: web-test firmware-test

lint: notice-check web-lint firmware-lint

lint-fix: web-lint-fix firmware-format

web-test:
	$(DOCKER) node:22-alpine npm test

web-lint:
	$(DOCKER) node:22-alpine npm run lint

web-lint-fix:
	$(DOCKER) node:22-alpine npm run lint -- --fix

NOTICE_BUILD = .build/notice

notice:
	mkdir -p $(NOTICE_BUILD)
	$(DOCKER) -e NOTICE_MODULES=/app/$(NOTICE_BUILD)/modules.json node:22-alpine \
		npx vite build --outDir $(NOTICE_BUILD)/dist --emptyOutDir
	python3 scripts/notice.py generate

notice-check:
	python3 scripts/notice.py check

hr-proxy:
	cd $(NCS_ANT) && $(WEST) build -p -b nrf52840dongle/nrf52840 ant/samples/ble_ant_app_hrm -d $(HR_BUILD) -- \
		-Dble_ant_app_hrm_EXTRA_CONF_FILE=$(HR_DIR)/ant_hrm_bridge.conf
	nrfutil nrf5sdk-tools pkg generate --hw-version 52 --sd-req 0x00 --application-version 1 \
		--application $(HR_BUILD)/ble_ant_app_hrm/zephyr/zephyr.hex $(HR_PKG)

# Press the dongle's RESET button first (red LED pulses).
hr-proxy-flash:
	@test -n "$(DFU_PORT)" || { echo "Dongle not in bootloader: press its RESET button"; exit 1; }
	nrfutil nrf5sdk-tools dfu usb-serial -pkg $(HR_PKG) -p $(DFU_PORT)

firmware:
	cd $(NCS_ANT) && $(WEST) build -b promicro_nrf52840/nrf52840/uf2 -s $(FW_DIR) -d $(FW_BUILD) $(FW_DEBUG_CONF)

# First time, or when the app does not run: double-tap the reset button.
firmware-flash:
	python3 $(FW_DIR)/scripts/flash.py $(FW_APP_BUILD)/zephyr/zephyr.uf2 $(if $(FW_PORT),--port $(FW_PORT))

firmware-test:
	cd $(NCS_ANT) && $(WEST) build --no-sysbuild -p auto -b native_sim/native/64 -s $(FW_DIR)/tests/unit -d $(FW_TEST_BUILD) -t run

firmware-format:
	clang-format -i $(FW_SOURCES)

firmware-format-check:
	clang-format --dry-run --Werror $(FW_SOURCES)
	@! grep -nE '.{$(shell expr $(FW_MAX_LINE_LENGTH) + 1)}' $(FW_SOURCES)

# Needs the builds of `make firmware` and `make firmware-test`.
firmware-tidy:
	@test -d $(FW_APP_BUILD) || (echo "firmware is not built" && exit 1)
	@test -d $(FW_TEST_BUILD) || (echo "firmware-test is not built" && exit 1)
	python3 $(FW_DIR)/scripts/gen_tidy_db.py $(FW_APP_BUILD) $(FW_TEST_BUILD) $(FW_TIDY_DB)/compile_commands.json
	python3 -c "import json,sys; print('\n'.join(sorted({e['file'] for e in json.load(open(sys.argv[1]))})))" $(FW_TIDY_DB)/compile_commands.json \
		| xargs -P$(shell nproc) -I{} clang-tidy -p $(FW_TIDY_DB) --quiet {} 2>/dev/null | $(TIDY_FILTER)

firmware-lint: firmware-format-check firmware-tidy
