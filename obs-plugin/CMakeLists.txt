cmake_minimum_required(VERSION 3.22)
project(igloohub-mobile-pov VERSION 1.0.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Shared 16-byte P1 wire protocol header
set(IGLOOHUB_PROTOCOL_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../protocol")

find_package(libobs REQUIRED)
find_package(FFmpeg REQUIRED COMPONENTS avcodec avutil)
find_package(Opus REQUIRED)
find_package(LibDataChannel QUIET)

add_library(igloohub-mobile-pov MODULE
    src/obs_plugin_main.cpp
    src/hw_video_decoder.cpp
    src/transport_receiver.cpp
    src/pov_hub.cpp
)

target_include_directories(igloohub-mobile-pov PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/src"
    "${IGLOOHUB_PROTOCOL_DIR}"
    ${FFMPEG_INCLUDE_DIRS}
)

target_link_libraries(igloohub-mobile-pov PRIVATE
    OBS::libobs
    FFmpeg::avcodec
    FFmpeg::avutil
    Opus::opus
)

if(TARGET LibDataChannel::LibDataChannel)
    target_link_libraries(igloohub-mobile-pov PRIVATE LibDataChannel::LibDataChannel)
    target_compile_definitions(igloohub-mobile-pov PRIVATE IGLOOHUB_HAS_LIBDATACHANNEL=1)
endif()

if(WIN32)
    target_link_libraries(igloohub-mobile-pov PRIVATE d3d11 dxgi ws2_32)
    target_compile_definitions(igloohub-mobile-pov PRIVATE
        NOMINMAX
        WIN32_LEAN_AND_MEAN
        IGLOOHUB_USE_D3D11VA=1
    )
else()
    target_compile_definitions(igloohub-mobile-pov PRIVATE IGLOOHUB_USE_VAAPI=1)
endif()

set_target_properties(igloohub-mobile-pov PROPERTIES
    PREFIX ""
    CXX_VISIBILITY_PRESET hidden
)
